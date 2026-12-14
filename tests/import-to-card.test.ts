import { describe, expect, it } from "vitest";
import { cardFromParsed, nameFromFileName, personalFromLines } from "../src/lib/import/to-card";
import { emptyCardData } from "../src/lib/schemas/card";

// Fictional data only.
const parsed = {
  patient: {
    fullName: "Вымышленная Тест",
    lines: ["ФИО: Вымышленная Тест", "Возраст: 30 лет", "Аллергии: на тестовый компонент", "Беременность: Да Нет", "Лактация: нет", "Цикл: регулярный", "Тип себосекреции: 3,5", "Рост: 170"],
  },
  sections: {
    skin: ["Первый абзац тестового текста", "Второй абзац"],
    care: ["Утро:", "умывание тестовым гелем", "не наносить Вечер: двойное очищение"],
    vitamins: ["Рекомендации по БАДам и витаминам: тестовый витамин", "Рекомендации по анализам:", "тестовый анализ"],
    conclusion: ["Итоговый текст"],
  },
  products: [
    { name: "тестовый гель альфа", price: "1 800 ₽", isAlternative: false },
    { name: "тестовая пенка бета", price: "аптека", isAlternative: true },
  ],
  procedures: [{ name: "тестовая процедура один", price: "9 000 ₽", isAlternative: false }],
};

describe("import → editable card", () => {
  it("moves every recognised section into the card", () => {
    const d = cardFromParsed(parsed, emptyCardData());
    expect(d.skin.blocks.map((b) => b.text)).toEqual(["Первый абзац тестового текста", "Второй абзац"]);
    expect(d.care.morning.map((b) => b.text)).toEqual(["умывание тестовым гелем", "не наносить"]);
    expect(d.care.evening.map((b) => b.text)).toEqual(["двойное очищение"]);
    expect(d.vitamins.supplements.map((b) => b.text)).toEqual(["тестовый витамин"]);
    expect(d.vitamins.tests.map((b) => b.text)).toEqual(["тестовый анализ"]);
    expect(d.conclusion.blocks[0].text).toBe("Итоговый текст");
    expect(d.products.items).toHaveLength(2);
    expect(d.products.items[0].variants[0].price).toMatchObject({ kind: "fixed", amount: 1800 });
    expect(d.products.items[1]).toMatchObject({ isAlternative: true });
    expect(d.products.items[1].variants[0].price).toMatchObject({ kind: "text", text: "аптека" });
    expect(d.procedures.plans[0].items[0]).toMatchObject({ name: "тестовая процедура один", price: { amount: 9000 } });
  });

  it("personal data: explicit answers only, ambiguous radio labels stay unspecified", () => {
    const p = personalFromLines(parsed.patient.lines, emptyCardData().personal);
    expect(p.ageText).toBe("30 лет");
    expect(p.allergies).toBe("на тестовый компонент");
    expect(p.pregnancy).toBe("unspecified");
    expect(p.lactation).toBe("no");
    expect(p.cycle).toBe("regular");
    expect(p.sebum).toBe(3.5);
    expect(p.custom).toEqual([expect.objectContaining({ label: "Рост", value: "170" })]);
    expect(p.thyroidState).toBe("unspecified");
  });
});

describe("patient name from a file name", () => {
  it.each([
    ["Копия_Копия_Карта_Вымышленная_Тестова-2 (2).pdf", "Вымышленная Тестова"],
    ["Копия карта Вымышленная Носова.pdf", "Вымышленная Носова"],
    ["Копия Копия Карта_ Вымышленная-3.pdf", "Вымышленная"],
    ["Карта_кристина.pdf", "кристина"],
    ["Копия_Копия_Копия_Карта_Вымышленная_Тестова_2.pdf", "Вымышленная Тестова"],
  ])("%s -> %s", (file, name) => expect(nameFromFileName(file)).toBe(name));
});
