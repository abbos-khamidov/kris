import type { CatalogProduct } from "./actions";

export type CatalogSort = "brand" | "name" | "price-asc" | "price-desc";

export const NO_BRAND_VALUE = "__none__";
export const NO_BRAND_LABEL = "Без бренда";

export interface BrandOption {
  value: string;
  label: string;
  count: number;
}

export interface CatalogFilterOptions {
  q?: string;
  brand?: string;
  categoryId?: string;
  includeArchived?: boolean;
  sort?: CatalogSort;
}

const ruCompare = (a: string, b: string) => a.localeCompare(b, "ru", { sensitivity: "base" });

export function productMinPrice(p: CatalogProduct): number | null {
  let min: number | null = null;
  for (const v of p.variants) {
    if (typeof v.price.amount === "number" && (min === null || v.price.amount < min)) {
      min = v.price.amount;
    }
  }
  return min;
}

export function extractBrandOptions(products: CatalogProduct[], includeArchived = false): BrandOption[] {
  const counts = new Map<string, { label: string; count: number }>();
  let noBrand = 0;

  for (const p of products) {
    if (!includeArchived && p.archived) continue;
    const raw = p.brand.trim();
    if (!raw) {
      noBrand++;
      continue;
    }
    const key = raw.toLowerCase();
    const cur = counts.get(key);
    if (cur) cur.count++;
    else counts.set(key, { label: raw, count: 1 });
  }

  const list: BrandOption[] = [...counts.values()]
    .sort((a, b) => ruCompare(a.label, b.label))
    .map((b) => ({ value: b.label, label: b.label, count: b.count }));

  if (noBrand > 0) list.push({ value: NO_BRAND_VALUE, label: NO_BRAND_LABEL, count: noBrand });
  return list;
}

export function filterAndSortProducts(products: CatalogProduct[], opts: CatalogFilterOptions = {}): CatalogProduct[] {
  const q = (opts.q ?? "").trim().toLowerCase();
  const brand = (opts.brand ?? "").trim();
  const categoryId = opts.categoryId ?? "";
  const includeArchived = opts.includeArchived ?? false;
  const sort = opts.sort ?? "brand";

  const filtered = products
    .filter((p) => includeArchived || !p.archived)
    .filter((p) => !categoryId || p.categoryId === categoryId)
    .filter((p) => {
      if (!brand) return true;
      if (brand === NO_BRAND_VALUE) return !p.brand.trim();
      return p.brand.trim().toLowerCase() === brand.toLowerCase();
    })
    .filter((p) => !q || `${p.brand} ${p.name} ${p.description}`.toLowerCase().includes(q));

  return [...filtered].sort((a, b) => {
    if (sort === "name") return ruCompare(a.name, b.name);
    if (sort === "price-asc" || sort === "price-desc") {
      const pa = productMinPrice(a);
      const pb = productMinPrice(b);
      if (pa === null && pb === null) return ruCompare(a.name, b.name);
      if (pa === null) return 1;
      if (pb === null) return -1;
      if (pa !== pb) return sort === "price-asc" ? pa - pb : pb - pa;
      return ruCompare(a.name, b.name);
    }
    const ba = a.brand.trim();
    const bb = b.brand.trim();
    if (ba && !bb) return -1;
    if (!ba && bb) return 1;
    const brandCmp = ruCompare(ba, bb);
    return brandCmp !== 0 ? brandCmp : ruCompare(a.name, b.name);
  });
}

export function groupProductsByBrand(products: CatalogProduct[]): { key: string; label: string; items: CatalogProduct[] }[] {
  const groups = new Map<string, { key: string; label: string; items: CatalogProduct[] }>();
  for (const p of products) {
    const raw = p.brand.trim();
    const key = raw ? raw.toLowerCase() : NO_BRAND_VALUE;
    const label = raw || "Солнцезащита / без бренда";
    const group = groups.get(key);
    if (group) group.items.push(p);
    else groups.set(key, { key, label, items: [p] });
  }
  return [...groups.values()];
}
