
"use server";

import { z } from "zod";
import { guard, ok } from "@/lib/action";
import { getCtx } from "@/lib/db";
import { normalizeKey } from "@/lib/format";
import { Block } from "@/lib/schemas/card";
import { BLOCK_KINDS, type TemplateKind } from "@/lib/templates";

import {
  cardSectionBlocks,
  cleanLibraryText,
  libraryBlockText,
  searchLibraryText,
  toPastFragment,
  type PastLibraryFragment,
} from "@/lib/templates/past-library";

type CardBlock = z.infer<typeof Block>;

interface VersionRow {
  card_id: string;
  version: number;
  snapshot: {
    card?: Record<string, unknown>;
    patient?: {
      fullName?: string;
    };
  };
  approved_at: string;
}

interface ImportedTemplateRow {
  kind: string;
  body: unknown;
  source: string;
  review_status: string;
  archived_at: string | null;
  updated_at: string;
}

function containsPatientName(
  text: string,
  names: ReadonlySet<string>,
): boolean {
  return normalizeKey(text)
    .split(" ")
    .some((word) => names.has(word));
}

export async function searchPastLibraryAction(
  kind: TemplateKind,
  query: string,
) {
  return guard<PastLibraryFragment[]>(async () => {
    const ctx = await getCtx();

    if (!BLOCK_KINDS.includes(kind)) {
      return {
        ok: false as const,
        error: "Этот раздел не поддерживает текстовую библиотеку",
      };
    }

    const needle = z.string().max(100).parse(query).trim();

    const [versions, templates, patients] = await Promise.all([
      ctx.db.select<VersionRow>("card_versions", {
        order: {
          col: "approved_at",
          asc: false,
        },
        limit: 500,
      }),

      ctx.db.select<ImportedTemplateRow>(
        "recommendation_templates",
        {
          where: {
            kind,
            source: "import",
            review_status: "approved",
            archived_at: null,
          },
          order: {
            col: "updated_at",
            asc: false,
          },
          limit: 500,
        },
      ),

      ctx.db.select<{ full_name: string }>("patients"),
    ]);

    const patientNames = new Set<string>();

    for (const patient of patients) {
      for (const token of normalizeKey(
        patient.full_name ?? "",
      ).split(" ")) {
        if (token.length >= 3) {
          patientNames.add(token);
        }
      }
    }

    const latest = new Map<string, VersionRow>();

    for (const version of versions) {
      if (!latest.has(version.card_id)) {
        latest.set(version.card_id, version);
      }
    }

    const results: PastLibraryFragment[] = [];
    const seen = new Set<string>();

    function append(
      blocks: CardBlock[],
      approvedAt: string,
      names: ReadonlySet<string>,
    ) {
      const safeBlocks: CardBlock[] = blocks
        .filter((block) => block.type !== "img")
        .map((block, index) => ({
          ...block,
          id: `library-block-${index + 1}`,
          text: cleanLibraryText(block.text),
          title: cleanLibraryText(block.title),
          items: block.items.map((item) =>
            cleanLibraryText(item),
          ),
          rows: block.rows.map((row) =>
            row.map((cell) => cleanLibraryText(cell)),
          ),
          caption: cleanLibraryText(block.caption),
          assetId: null,
        }))
        .filter((block) =>
          Boolean(libraryBlockText([block])),
        );

      const text = libraryBlockText(safeBlocks);

      if (!text) return;

      // Do not silently modify medical text to remove names.
      // Exclude potentially identifying fragments instead.
      if (containsPatientName(text, names)) return;

      if (!searchLibraryText(text, needle)) return;

      const key = normalizeKey(text);

      if (!key || seen.has(key)) return;

      const fragment = toPastFragment(
        safeBlocks,
        kind,
        approvedAt,
        results.length,
      );

      if (!fragment) return;

      seen.add(key);
      results.push(fragment);
    }

    // Include only the latest approved version of each card.
    for (const version of latest.values()) {
      const card = version.snapshot?.card;

      if (!card) continue;

      const names = new Set(patientNames);

      const sourceName =
        version.snapshot?.patient?.fullName ?? "";

      for (const token of normalizeKey(sourceName).split(" ")) {
        if (token.length >= 3) {
          names.add(token);
        }
      }

      const blocks = cardSectionBlocks(card, kind);

      if (blocks.length > 0) {
        append(blocks, version.approved_at, names);
      }
    }

    // Include explicitly approved PDF-import materials.
    // Pending or archived materials must never appear.
    for (const template of templates) {
      if (
        template.archived_at ||
        template.source !== "import" ||
        template.review_status !== "approved"
      ) {
        continue;
      }

      const parsed = z.array(Block).safeParse(template.body);

      if (!parsed.success) continue;

      append(
        parsed.data,
        template.updated_at,
        patientNames,
      );
    }

    results.sort((a, b) =>
      b.approvedAt.localeCompare(a.approvedAt),
    );

    return ok(results.slice(0, 100));
  });
}
