import { describe, expect, it } from "vitest";
import { cardSectionBlocks, cleanLibraryText, libraryBlockText, searchLibraryText } from "../src/lib/templates/past-library";
import { mkBlock } from "../src/lib/schemas/card";

const block = (text: string) => ({ ...mkBlock("p", text), id: "f1e2d3c4-1234-4234-9234-123456789abc" });

describe("past card library", () => {
  it("returns only the selected section and maps all reusable text section kinds", () => {
    const card = {
      skin: { blocks: [block("Кожа сухая")] },
      care: { morning: [block("Утренний уход")], evening: [block("Вечерний уход")], notes: [block("Барьерный крем")] },
      actives: { blocks: [block("Ретинол 0,3%") ] },
      nutrition: { main: [block("Пить воду")], extra: [block("Омега-3 1000 мг")] },
      vitamins: { supplements: [block("Витамин D 2000 МЕ")], tests: [block("25(OH)D")] },
      conclusion: { blocks: [block("Контроль через 4 недели")] },
    };
    expect(cardSectionBlocks(card, "skin").map((b) => b.text)).toEqual(["Кожа сухая"]);
    expect(cardSectionBlocks(card, "evening").map((b) => b.text)).toEqual(["Вечерний уход"]);
    expect(cardSectionBlocks(card, "barrier").map((b) => b.text)).toEqual(["Барьерный крем"]);
    expect(cardSectionBlocks(card, "nutrition").map((b) => b.text)).toEqual(["Пить воду", "Омега-3 1000 мг"]);
    for (const kind of ["skin", "morning", "evening", "barrier", "actives", "nutrition", "vitamins", "tests", "conclusion"] as const) {
      expect(cardSectionBlocks(card, kind).length).toBeGreaterThan(0);
    }
  });

  it("removes UUIDs from user content while retaining dosage, numbers and markup", () => {
    const uuid = "f1e2d3c4-1234-4234-9234-123456789abc";
    expect(cleanLibraryText(`id: ${uuid} **Ретинол 0,3%** ежедневно`)).toBe("**Ретинол 0,3%** ежедневно");
    const blocks = cardSectionBlocks({ skin: { blocks: [block(`Текст ${uuid}, 2 раза в день`)] } }, "skin");
    expect(libraryBlockText(blocks)).toBe("Текст , 2 раза в день");
    expect(libraryBlockText(blocks)).not.toMatch(/[0-9a-f]{8}-[0-9a-f-]{27}/i);
  });

  it("searches Russian text case-insensitively and ignores ё/е differences", () => {
    expect(searchLibraryText("Уход за кожей и крем", "КРЕМ")).toBe(true);
    expect(searchLibraryText("ежедневный уход", "ЕЖЕДНЕВНЫЙ")).toBe(true);
    expect(searchLibraryText("утренний уход", "вечерний")).toBe(false);
  });

  it("keeps metadata IDs out of display text", () => {
    const blocks = cardSectionBlocks({ skin: { blocks: [block("Синтетический текст")] } }, "skin");
    expect(libraryBlockText(blocks)).not.toContain("f1e2d3c4");
    expect(blocks[0].id).toBe("library-block-1");
  });
});
