import { CardData, mkBlock, type Block, type Personal, type ProcedureItem, type ProductItem } from "@/lib/schemas/card";
import { uid, type Price } from "@/lib/schemas/common";
import type { ParsedCard } from "./parse";
import { priceAmount } from "./parse";

/**
 * Turns a parsed reference card into an editable DRAFT card for a patient. It only moves the text of the
 * source document into the matching fields; nothing is invented, and medical yes/no fields are set only
 * when the source states them unambiguously (otherwise they stay «Не указано»). The specialist reviews
 * and approves the card as usual.
 */

const para = (text: string): Block => mkBlock("p", text.trim());

function priceOf(s: string): Price {
  const t = s.trim();
  if (!t) return { kind: "fixed", amount: null, max: null, text: "" };
  const amount = priceAmount(t);
  return amount ? { kind: "fixed", amount, max: null, text: "" } : { kind: "text", amount: null, max: null, text: t.slice(0, 80) };
}

/** «да» / «нет» only when it is the whole answer; "Да Нет" (radio labels without a mark) is ambiguous. */
function yesNo(v: string): "yes" | "no" | null {
  const t = v.trim().toLowerCase().replace(/[.,;]+$/, "");
  if (/^(да|есть)$/.test(t)) return "yes";
  if (/^(нет|отсутству\S*)$/.test(t)) return "no";
  return null;
}

export function personalFromLines(lines: string[], base: Personal): Personal {
  const p: Personal = structuredClone(base);
  p.custom = [...p.custom];
  for (const raw of lines) {
    const m = /^([^:]{2,60}):\s*(.*)$/.exec(raw.trim());
    if (!m) continue;
    const label = m[1].trim();
    const value = m[2].trim();
    const l = label.toLowerCase();
    if (/^фио/.test(l)) continue;
    if (/возраст/.test(l)) {
      if (value) p.ageText = value.slice(0, 40);
    } else if (/аллерг/.test(l)) {
      const yn = yesNo(value);
      if (yn) p.allergiesState = yn;
      else if (value) {
        p.allergies = value.slice(0, 400);
        p.allergiesState = "yes";
      }
    } else if (/хронич/.test(l)) {
      const yn = yesNo(value);
      if (yn) p.chronicState = yn;
      else if (value) {
        p.chronic = value.slice(0, 400);
        p.chronicState = "yes";
      }
    } else if (/щитовид/.test(l)) {
      const yn = yesNo(value);
      if (yn) p.thyroidState = yn;
      else if (value) p.thyroid = value.slice(0, 400);
    } else if (/гормон/.test(l)) {
      const yn = yesNo(value);
      if (yn) p.hormoneTests = yn;
      else if (value && !/да\s+нет/i.test(value)) p.hormoneTestsNote = value.slice(0, 300);
    } else if (/^цикл/.test(l)) {
      const t = value.toLowerCase();
      if (/^нерегуляр/.test(t)) p.cycle = "irregular";
      else if (/^регуляр/.test(t) && !/нерегуляр/.test(t)) p.cycle = "regular";
    } else if (/беремен/.test(l)) {
      const yn = yesNo(value);
      if (yn) p.pregnancy = yn;
      else if (/^планир/i.test(value)) p.pregnancy = "planning";
    } else if (/лактац/.test(l)) {
      const yn = yesNo(value);
      if (yn) p.lactation = yn;
    } else if (/себосекрец/.test(l)) {
      if (value) {
        p.sebumText = value.slice(0, 40);
        const n = Number(value.replace(",", "."));
        if (Number.isFinite(n) && n >= 1 && n <= 5) p.sebum = Math.round(n * 2) / 2;
      }
    } else if (value && p.custom.length < 20) {
      p.custom.push({ id: uid(), label: label.slice(0, 80), value: value.slice(0, 400) });
    }
  }
  return p;
}

/**
 * Splits paragraphs by sub-headings such as «Утро:» / «Вечер:» (at the start or inside a paragraph, since
 * the PDF text may run them together); the heading itself is dropped.
 */
function splitBy(paras: string[], heads: { re: RegExp; to: number }[], buckets: number): Block[][] {
  const out: Block[][] = Array.from({ length: buckets }, () => []);
  let cur = 0;
  for (const p0 of paras) {
    let rest = p0.trim();
    while (rest) {
      let hit: { index: number; len: number; to: number } | null = null;
      for (const h of heads) {
        const m = new RegExp(`(?<!\\p{L})(?:${h.re.source})`, "iu").exec(rest);
        if (m && (!hit || m.index < hit.index)) hit = { index: m.index, len: m[0].length, to: h.to };
      }
      if (!hit) {
        out[cur].push(para(rest));
        break;
      }
      const before = rest.slice(0, hit.index).trim();
      if (before) out[cur].push(para(before));
      cur = hit.to;
      rest = rest.slice(hit.index + hit.len).trim();
    }
  }
  return out;
}

function productItems(list: ParsedCard["products"]): ProductItem[] {
  return list.slice(0, 80).map((x) => ({
    id: uid(),
    productId: null,
    label: "",
    brand: "",
    name: x.name.slice(0, 200).trim(),
    isAlternative: x.isAlternative,
    variants: x.price.trim() ? [{ id: uid(), volume: "", price: priceOf(x.price) }] : [],
    note: x.name.length > 200 ? x.name.slice(200, 600).trim() : "",
    url: "",
  }));
}

function procedureItems(list: ParsedCard["procedures"]): ProcedureItem[] {
  return list.slice(0, 40).map((x) => {
    const long = x.name.length > 200;
    return {
      id: uid(),
      name: long ? x.name.slice(0, 200).replace(/\s+\S*$/, "").trim() : x.name.trim(),
      description: long ? x.name.slice(0, 1500) : "",
      sessions: "",
      frequency: "",
      dosage: "",
      volume: "",
      isAlternative: x.isAlternative,
      price: priceOf(x.price),
    };
  });
}

/** Fills a fresh card (design + personal from the patient) with everything recognised in the source PDF. */
export function cardFromParsed(parsed: Pick<ParsedCard, "patient" | "sections" | "products" | "procedures">, base: CardData): CardData {
  const d: CardData = structuredClone(base);
  const s = parsed.sections;
  d.personal = personalFromLines(parsed.patient.lines ?? [], d.personal);

  d.skin.blocks = (s.skin ?? []).map(para);

  const [morning, evening] = splitBy(
    s.care ?? [],
    [
      { re: /утро\s*:/, to: 0 },
      { re: /вечер\s*:/, to: 1 },
    ],
    2,
  );
  d.care.morning = morning;
  d.care.evening = evening;

  d.actives.blocks = (s.actives ?? []).map(para);

  const [main, extra] = splitBy(
    s.nutrition ?? [],
    [
      { re: /рекомендации по питанию\s*:/, to: 0 },
      { re: /дополнения\s*:/, to: 1 },
    ],
    2,
  );
  d.nutrition.main = main;
  d.nutrition.extra = extra;

  const [supplements, tests] = splitBy(
    s.vitamins ?? [],
    [
      { re: /рекомендации по (?:бадам|витаминам)[^:]{0,40}:/, to: 0 },
      { re: /рекомендации по анализам\s*:/, to: 1 },
    ],
    2,
  );
  d.vitamins.supplements = supplements;
  d.vitamins.tests = tests;

  d.conclusion.blocks = (s.conclusion ?? []).map(para);
  d.products.items = productItems(parsed.products ?? []);
  const procs = procedureItems(parsed.procedures ?? []);
  d.procedures.plans = procs.length ? [{ id: uid(), title: "Основной план", items: procs }] : [];

  // cap block lists to the schema limits
  for (const list of [d.skin.blocks, d.care.morning, d.care.evening, d.actives.blocks, d.nutrition.main, d.nutrition.extra, d.vitamins.supplements, d.vitamins.tests, d.conclusion.blocks]) list.splice(120);
  return CardData.parse(d);
}

/** Patient name from a file name like «Копия_Копия_Карта_Олеся_Носова-2 (2).pdf» -> «Олеся Носова». */
export function nameFromFileName(file: string): string {
  return file
    .replace(/\.pdf$/gi, "")
    .replace(/\.pdf$/gi, "")
    .replace(/[_]+/g, " ")
    .replace(/\(\d+\)/g, " ")
    .replace(/(?<!\p{L})(копия|карта|пациента?)(?!\p{L})/giu, " ")
    .replace(/[-\s]+\d+\s*$/u, "")
    .replace(/\s+\d+(?=\s|$)/gu, " ")
    .replace(/^[\s\-–.,:]+|[\s\-–.,:]+$/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}
