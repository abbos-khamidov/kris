import { describe, expect, it } from "vitest";
import { PRESET_CATALOG, productKey } from "@/app/(app)/catalog/preset";
import { extractBrandOptions, filterAndSortProducts, groupProductsByBrand, NO_BRAND_VALUE } from "@/app/(app)/catalog/filter";
import type { CatalogProduct } from "@/app/(app)/catalog/actions";
import { DEFAULT_CATEGORIES } from "@/lib/templates";

const toCatalogProducts = (): CatalogProduct[] =>
  PRESET_CATALOG.map((p, i) => ({
    id: `p-${i}`,
    name: p.name,
    brand: p.brand,
    categoryId: p.category,
    description: "",
    variants: p.variants.map((v, j) => ({
      id: `v-${i}-${j}`,
      volume: v.volume,
      price: { kind: "fixed", amount: v.amount, max: null, text: "" },
    })),
    url: "",
    restrictions: "",
    alternatives: [],
    inStock: true,
    archived: false,
  }));

describe("preset catalog", () => {
  it("contains all 113 unique products with valid categories and positive prices", () => {
    expect(PRESET_CATALOG).toHaveLength(113);
    const seen = new Set<string>();
    const validCats = new Set<string>(DEFAULT_CATEGORIES);

    for (const item of PRESET_CATALOG) {
      expect(item.name.trim().length).toBeGreaterThanOrEqual(2);
      expect(validCats.has(item.category)).toBe(true);
      expect(item.variants.length).toBeGreaterThan(0);
      for (const v of item.variants) {
        expect(v.amount).toBeGreaterThan(0);
      }
      const key = productKey(item.brand, item.name);
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  });
});

describe("catalog filtering & sorting", () => {
  const all = toCatalogProducts();

  it("extracts brands with accurate counts including no-brand items", () => {
    const brands = extractBrandOptions(all);
    const byValue = new Map(brands.map((b) => [b.value, b.count]));
    expect(byValue.get("Janssen")).toBe(10);
    expect(byValue.get("Klapp")).toBe(3);
    expect(byValue.get("Sesderma")).toBe(16);
    expect(byValue.get("Ангиофарм")).toBe(20);
    expect(byValue.get("Skin Synergy")).toBe(24);
    expect(byValue.get("Skinsophy")).toBe(16);
    expect(byValue.get("Reviderm")).toBe(8);
    expect(byValue.get("Мезалтера")).toBe(8);
    expect(byValue.get(NO_BRAND_VALUE)).toBe(8);
  });

  it("filters by brand, category, and search query", () => {
    const janssen = filterAndSortProducts(all, { brand: "Janssen" });
    expect(janssen).toHaveLength(10);

    const noBrand = filterAndSortProducts(all, { brand: NO_BRAND_VALUE });
    expect(noBrand).toHaveLength(8);

    const spf = filterAndSortProducts(all, { categoryId: "SPF" });
    expect(spf).toHaveLength(10);

    const search = filterAndSortProducts(all, { q: "ретиналь" });
    expect(search.length).toBeGreaterThanOrEqual(3);
  });

  it("sorts by price ascending and descending", () => {
    const asc = filterAndSortProducts(all, { sort: "price-asc" });
    const desc = filterAndSortProducts(all, { sort: "price-desc" });
    expect(asc[0].name).toBe("Маски тканевые");
    expect(desc[0].name).toBe("Набор Factor G + Sesgen");
  });

  it("groups products by brand cleanly", () => {
    const sorted = filterAndSortProducts(all, { sort: "brand" });
    const groups = groupProductsByBrand(sorted);
    expect(groups).toHaveLength(9);
    expect(groups[groups.length - 1].key).toBe(NO_BRAND_VALUE);
  });
});
