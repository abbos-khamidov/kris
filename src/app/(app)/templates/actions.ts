
"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { guard, ok } from "@/lib/action";
import { getCtx } from "@/lib/db";
import { normalizeKey } from "@/lib/format";
import { Block } from "@/lib/schemas/card";

import {
  TEMPLATE_KINDS,
  type TemplateKind,
} from "@/lib/templates";

import { stripInline } from "@/pdf/inline";
import { logActivity } from "@/lib/services/activity";

export interface TemplateItem {
  id: string;
  kind: TemplateKind;
  title: string;
  favorite: boolean;
  useCount: number;
  source: string;
  preview: string;
  reviewStatus: string;
}

interface Row {
  kind: TemplateKind;
  title: string;
  body: unknown;
  favorite: boolean;
  use_count: number;
  source: string;
  review_status: string;
  archived_at: string | null;
  content_key: string;
}

const TECHNICAL_FIELDS = new Set([
  "id",
  "type",
  "assetId",
  "productId",
  "illustrationId",
  "owner_id",
  "created_at",
  "updated_at",
  "header",
  "schemaVersion",
  "kind",
]);

/**
 * Extract only user-facing content.
 * Internal identifiers must not enter previews or search.
 */
function bodyText(body: unknown): string {
  if (body == null) return "";

  if (typeof body === "string") {
    return stripInline(body);
  }

  if (Array.isArray(body)) {
    return body
      .map(bodyText)
      .filter(Boolean)
      .join("\n");
  }

  if (typeof body === "object") {
    const block = Block.safeParse(body);

    if (block.success) {
      const b = block.data;

      return [
        b.title,
        b.text,
        ...b.items,
        ...b.rows.flat(),
        b.caption,
      ]
        .filter(Boolean)
        .map(stripInline)
        .join("\n");
    }

    return Object.entries(
      body as Record<string, unknown>,
    )
      .filter(([key]) => !TECHNICAL_FIELDS.has(key))
      .map(([, value]) => bodyText(value))
      .filter(Boolean)
      .join(" ");
  }

  return "";
}

const toItem = (
  r: Row & { id: string },
): TemplateItem => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  favorite: r.favorite,
  useCount: r.use_count,
  source: r.source,
  preview: bodyText(r.body)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220),
  reviewStatus: r.review_status,
});

export async function listTemplatesAction(
  input: {
    kind?: string;
    q?: string;
  } = {},
) {
  return guard<TemplateItem[]>(async () => {
    const ctx = await getCtx();

    const kind = input.kind
      ? z.enum(TEMPLATE_KINDS).parse(input.kind)
      : undefined;

    const rows = await ctx.db.select<Row>(
      "recommendation_templates",
      {
        where: {
          ...(kind ? { kind } : {}),
          review_status: "approved",
          archived_at: null,
        },
        order: {
          col: "updated_at",
          asc: false,
        },
        limit: 500,
      },
    );

    const q = normalizeKey(input.q ?? "");

    const items = rows
      .filter(
        (row) =>
          !row.archived_at &&
          row.review_status === "approved",
      )
      .filter((row) => {
        if (!q) return true;

        const searchable = normalizeKey(
          `${row.title} ${bodyText(row.body)}`,
        );

        return searchable.includes(q);
      })
      .map(toItem);

    items.sort(
      (a, b) =>
        Number(b.favorite) -
          Number(a.favorite) ||
        b.useCount - a.useCount,
    );

    return ok(items);
  });
}

export async function getTemplateAction(
  id: string,
  countUse = true,
) {
  return guard<{
    title: string;
    kind: TemplateKind;
    body: unknown;
  }>(async () => {
    const ctx = await getCtx();

    const row = await ctx.db.get<Row>(
      "recommendation_templates",
      id,
    );

    if (
      !row ||
      row.archived_at ||
      row.review_status !== "approved"
    ) {
      return {
        ok: false as const,
        error: "Шаблон не найден или не подтверждён",
      };
    }

    if (countUse) {
      await ctx.db.update(
        "recommendation_templates",
        id,
        {
          use_count: row.use_count + 1,
        },
      );
    }

    return ok({
      title: row.title,
      kind: row.kind,
      body: row.body,
    });
  });
}

const Save = z.object({
  id: z.string().optional(),

  kind: z.enum(TEMPLATE_KINDS),

  title: z
    .string()
    .trim()
    .min(2, "Укажите название шаблона")
    .max(120),

  body: z.unknown(),
});

async function patientNameTokens(
  ctx: Awaited<ReturnType<typeof getCtx>>,
) {
  const patients = await ctx.db.select<{
    full_name: string;
  }>("patients");

  const names = new Set<string>();

  for (const patient of patients) {
    for (const word of normalizeKey(
      patient.full_name ?? "",
    ).split(" ")) {
      if (word.length >= 4) {
        names.add(word);
      }
    }
  }

  return names;
}

export async function saveTemplateAction(
  input: unknown,
) {
  return guard<{
    id: string;
    duplicate: boolean;
  }>(async () => {
    const ctx = await getCtx();
    const value = Save.parse(input);

    if (
      JSON.stringify(value.body ?? null).length >
      200_000
    ) {
      return {
        ok: false as const,
        error: "Шаблон слишком большой",
      };
    }

    const content = bodyText(value.body);

    const text = normalizeKey(
      `${value.title} ${content}`,
    );

    const names = await patientNameTokens(ctx);

    const hits = text
      .split(" ")
      .filter((word) => names.has(word));

    if (hits.length > 0) {
      return {
        ok: false as const,
        error:
          "В шаблоне могут содержаться персональные данные пациента. Проверьте текст.",
      };
    }

    const key = normalizeKey(content);

    if (!value.id && key) {
      // Compare actual content as well as the stored key.
      // Older records may contain legacy content keys.
      const existing = await ctx.db.select<Row>(
        "recommendation_templates",
        {
          where: {
            kind: value.kind,
            archived_at: null,
          },
        },
      );

      const same = existing.find(
        (row) =>
          !row.archived_at &&
          (
            row.content_key === key ||
            normalizeKey(bodyText(row.body)) === key
          ),
      );

      if (same) {
        return ok({
          id: same.id,
          duplicate: true,
        });
      }
    }

    const previous = value.id
      ? await ctx.db.get<Row>(
          "recommendation_templates",
          value.id,
        )
      : null;

    if (value.id && !previous) {
      return {
        ok: false as const,
        error: "Шаблон не найден",
      };
    }

    const values = {
      kind: value.kind,
      title: value.title,
      body: value.body ?? [],
      content_key: key,
      source: previous?.source ?? "manual",
      review_status: "approved",
    };

    const row = value.id
      ? await ctx.db.update(
          "recommendation_templates",
          value.id,
          values,
        )
      : await ctx.db.insert(
          "recommendation_templates",
          {
            ...values,
            favorite: false,
            use_count: 0,
            archived_at: null,
          },
        );

    await logActivity(
      ctx,
      "template.save",
      "template",
      row.id,
      {
        kind: value.kind,
      },
    );

    revalidatePath("/templates");

    return ok({
      id: row.id,
      duplicate: false,
    });
  });
}

export async function toggleFavoriteAction(
  id: string,
) {
  return guard(async () => {
    const ctx = await getCtx();

    const row = await ctx.db.get<Row>(
      "recommendation_templates",
      id,
    );

    if (!row || row.archived_at) {
      return {
        ok: false as const,
        error: "Шаблон не найден",
      };
    }

    await ctx.db.update(
      "recommendation_templates",
      id,
      {
        favorite: !row.favorite,
      },
    );

    revalidatePath("/templates");

    return ok();
  });
}

export async function archiveTemplateAction(
  id: string,
) {
  return guard(async () => {
    const ctx = await getCtx();

    await ctx.db.update(
      "recommendation_templates",
      id,
      {
        archived_at: new Date().toISOString(),
      },
    );

    await logActivity(
      ctx,
      "template.archive",
      "template",
      id,
    );

    revalidatePath("/templates");

    return ok();
  });
}

export interface PastFragment {
  id: string;
  section: string;
  text: string;
  blocks: Block[];
  approvedAt: string;
}

/**
 * Legacy export retained for compatibility.
 * Delegate to the section-specific library action.
 */
export async function searchApprovedAction(q: string) {
  return guard<PastFragment[]>(async () => {
    const { searchPastLibraryAction } = await import(
      "./past-actions"
    );

    const kinds = [
      "skin",
      "morning",
      "evening",
      "barrier",
      "actives",
      "nutrition",
      "vitamins",
      "tests",
      "conclusion",
    ] as const;

    const results = await Promise.all(
      kinds.map((kind) =>
        searchPastLibraryAction(kind, q),
      ),
    );

    const fragments: PastFragment[] = [];

    for (let i = 0; i < results.length; i++) {
      const result = results[i];

      if (!result.ok) {
        return {
          ok: false as const,
          error: result.error,
        };
      }

      for (const fragment of result.data) {
        fragments.push({
          ...fragment,
          id: `${kinds[i]}:${fragment.id}`,
        });
      }
    }

    fragments.sort((a, b) =>
      b.approvedAt.localeCompare(a.approvedAt),
    );

    return ok(fragments.slice(0, 100));
  });
}
