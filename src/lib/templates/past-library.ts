import { Block, type Block as CardBlock } from "@/lib/schemas/card";
import { normalizeKey } from "@/lib/format";
import { TEMPLATE_LABEL, type TemplateKind } from "@/lib/templates";

/** A section-specific view of an approved card or explicitly approved PDF-import template. */
export interface PastLibraryFragment {
  id: string;
  section: string;
  text: string;
  blocks: CardBlock[];
  approvedAt: string;
}

type CardPath = (card: Record<string, unknown>) => unknown;
const CARD_PATHS: Partial<Record<TemplateKind, CardPath[]>> = {
  skin: [(card) => (card.skin as { blocks?: unknown } | undefined)?.blocks],
  morning: [(card) => (card.care as { morning?: unknown } | undefined)?.morning],
  evening: [(card) => (card.care as { evening?: unknown } | undefined)?.evening],
  barrier: [(card) => (card.care as { notes?: unknown } | undefined)?.notes],
  actives: [(card) => (card.actives as { blocks?: unknown } | undefined)?.blocks],
  nutrition: [
    (card) => (card.nutrition as { main?: unknown } | undefined)?.main,
    (card) => (card.nutrition as { extra?: unknown } | undefined)?.extra,
  ],
  vitamins: [(card) => (card.vitamins as { supplements?: unknown } | undefined)?.supplements],
  tests: [(card) => (card.vitamins as { tests?: unknown } | undefined)?.tests],
  conclusion: [(card) => (card.conclusion as { blocks?: unknown } | undefined)?.blocks],
};

const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/giu;
const TECHNICAL_PREFIX = /^\s*(?:id|uuid|block|asset)\s*[:=#-]\s*/iu;

/** Remove identifiers only from user-facing text; preserve meaningful numbers, doses and formatting. */
export function cleanLibraryText(value: string, privateTokens: readonly string[] = []): string {
  let text = value.replace(UUID, "").replace(TECHNICAL_PREFIX, "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFD]/g, "");
  for (const token of privateTokens) {
    if (token.length < 3) continue;
    text = text.replace(new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu"), "");
  }
  return text.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function safeBlocks(value: unknown, privateTokens: readonly string[]): CardBlock[] {
  const parsed = Block.array().safeParse(value);
  if (!parsed.success) return [];
  return parsed.data.flatMap((source, index) => {
    // Images in a patient-specific card are not text-library material and may contain patient media.
    if (source.type === "img") return [];
    const block: CardBlock = {
      ...source,
      id: `library-block-${index + 1}`,
      title: cleanLibraryText(source.title, privateTokens),
      text: cleanLibraryText(source.text, privateTokens),
      items: source.items.map((item) => cleanLibraryText(item, privateTokens)).filter(Boolean),
      rows: source.rows.map((row) => row.map((cell) => cleanLibraryText(cell, privateTokens))),
      assetId: null,
      caption: cleanLibraryText(source.caption, privateTokens),
    };
    const hasText = [block.title, block.text, block.caption, ...block.items, ...block.rows.flat()].some(Boolean);
    return hasText ? [block] : [];
  });
}

/** Text extraction deliberately excludes every identifier/metadata property. */
export function libraryBlockText(blocks: readonly CardBlock[]): string {
  return blocks
    .flatMap((block) => [block.title, block.text, ...block.items, ...block.rows.flat(), block.caption])
    .filter(Boolean)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function cardSectionBlocks(card: Record<string, unknown>, kind: TemplateKind, privateTokens: readonly string[] = []) {
  return (CARD_PATHS[kind] ?? []).flatMap((pick) => safeBlocks(pick(card), privateTokens));
}

export function toPastFragment(
  blocks: CardBlock[],
  kind: TemplateKind,
  approvedAt: string,
  index: number,
): PastLibraryFragment | null {
  const text = libraryBlockText(blocks);
  if (!text) return null;
  return { id: `past-${index}`, section: TEMPLATE_LABEL[kind], text, blocks, approvedAt };
}

export function searchLibraryText(text: string, query: string): boolean {
  const needle = normalizeKey(query);
  return !needle || normalizeKey(text).includes(needle);
}
