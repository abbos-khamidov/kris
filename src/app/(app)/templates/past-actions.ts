"use server";
import { z } from "zod";
import { guard, ok } from "@/lib/action";
import { getCtx } from "@/lib/db";
import { normalizeKey } from "@/lib/format";
import { Block } from "@/lib/schemas/card";
import { BLOCK_KINDS, type TemplateKind } from "@/lib/templates";
import { cardSectionBlocks, cleanLibraryText, libraryBlockText, searchLibraryText, toPastFragment, type PastLibraryFragment } from "@/lib/templates/past-library";

/**
 * Search only the requested section in the latest approved card version, plus PDF-import material
 * that has already been explicitly approved into the owner's template library. Pending candidates
 * are never returned. Database access remains user-scoped and protected by RLS.
 */
export async function searchPastLibraryAction(kind: TemplateKind, query: string) {
  return guard<PastLibraryFragment[]>(async () => {
    const ctx = await getCtx();
    const validKind = z.enum(BLOCK_KINDS as [string, ...string[]]).parse(kind) as TemplateKind;
    const needle = z.string().max(100).parse(query).trim();
    const [versions, templates, patients] = await Promise.all([
      ctx.db.select<{ card_id: string; version: number; snapshot: { card?: Record<string, unknown>; patient?: { fullName?: string } }; approved_at: string }>("card_versions", {
        order: { col: "approved_at" },
        limit: 500,
      }),
      ctx.db.select<{ kind: string; body: unknown; source: string; review_status: string; archived_at: string | null; updated_at: string }>("recommendation_templates", {
        where: { kind: validKind, source: "import", review_status: "approved" },
        order: { col: "updated_at" },
        limit: 500,
      }),
      ctx.db.select<{ full_name: string }>("patients", { columns: ["full_name"], limit: 1000 }),
    ]);

    const privateTokens = patients.flatMap((patient) => normalizeKey(patient.full_name).split(" ").filter((word) => word.length >= 3));
    const latest = new Map<string, (typeof versions)[number]>();
    for (const version of versions) {
      if (!latest.has(version.card_id)) latest.set(version.card_id, version);
    }

    const results: PastLibraryFragment[] = [];
    const seen = new Set<string>();
    const append = (blocks: ReturnType<typeof Block.array.parse>, approvedAt: string) => {
      const safe = blocks.map((block, index) => ({
        ...block,
        id: `library-block-${index + 1}`,
        text: cleanLibraryText(block.text, privateTokens),
        title: cleanLibraryText(block.title, privateTokens),
        items: block.items.map((item) => cleanLibraryText(item, privateTokens)).filter(Boolean),
        rows: block.rows.map((row) => row.map((cell) => cleanLibraryText(cell, privateTokens))),
        caption: cleanLibraryText(block.caption, privateTokens),
        assetId: null,
      })).filter((block) => block.type !== "img" && [block.title, block.text, block.caption, ...block.items, ...block.rows.flat()].some(Boolean));
      const text = libraryBlockText(safe);
      if (!text || !searchLibraryText(text, needle)) return;
      const key = normalizeKey(text);
      if (!key || seen.has(key)) return;
      seen.add(key);
      const fragment = toPastFragment(safe, validKind, approvedAt, results.length);
      if (fragment) results.push(fragment);
    };

    for (const version of latest.values()) {
      const card = version.snapshot?.card;
      if (!card) continue;
      const name = version.snapshot?.patient?.fullName ?? "";
      const tokens = [...privateTokens, ...normalizeKey(name).split(" ").filter((word) => word.length >= 3)];
      const blocks = cardSectionBlocks(card, validKind, tokens);
      if (blocks.length) append(blocks, version.approved_at);
    }

    for (const template of templates) {
      if (template.archived_at || template.source !== "import" || template.review_status !== "approved") continue;
      const parsed = Block.array().safeParse(template.body);
      if (parsed.success) append(parsed.data, template.updated_at);
    }

    results.sort((a, b) => b.approvedAt.localeCompare(a.approvedAt));
    return ok(results.slice(0, 100));
  });
}
