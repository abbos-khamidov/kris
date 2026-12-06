"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Download, Loader2, Pencil, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Field, Segmented } from "@/components/fields";
import { PriceEditor } from "@/components/price-editor";
import { VoiceInput } from "@/components/voice-input";
import { formatPrice } from "@/lib/format";
import { emptyPrice, uid } from "@/lib/schemas/common";
import { archiveProductAction, deleteProductAction, importPresetCatalogAction, saveProductAction, type CatalogProduct } from "./actions";
import { extractBrandOptions, filterAndSortProducts, groupProductsByBrand, type CatalogSort } from "./filter";
import { PRESET_CATALOG, productKey } from "./preset";

type Cat = { id: string; name: string };
const blank = (): CatalogProduct => ({
  id: "",
  name: "",
  brand: "",
  categoryId: null,
  description: "",
  variants: [{ id: uid(), volume: "", price: emptyPrice() }],
  url: "",
  restrictions: "",
  alternatives: [],
  inStock: true,
  archived: false,
});

export function CatalogManager({ categories, initial }: { categories: Cat[]; initial: CatalogProduct[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [brand, setBrand] = useState("");
  const [cat, setCat] = useState("");
  const [sort, setSort] = useState<CatalogSort>("brand");
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<CatalogProduct | null>(null);
  const [mode, setMode] = useState<"quick" | "full">("quick");
  const [pending, start] = useTransition();

  const brandOptions = useMemo(() => extractBrandOptions(initial, showArchived), [initial, showArchived]);
  const rows = useMemo(
    () => filterAndSortProducts(initial, { q, brand, categoryId: cat, includeArchived: showArchived, sort }),
    [initial, q, brand, cat, showArchived, sort],
  );
  const groups = useMemo(
    () => (sort === "brand" && !brand ? groupProductsByBrand(rows) : null),
    [rows, sort, brand],
  );
  const activeTotal = useMemo(
    () => initial.filter((p) => showArchived || !p.archived).length,
    [initial, showArchived],
  );
  const missingPresetCount = useMemo(() => {
    const existing = new Set(initial.map((p) => productKey(p.brand, p.name)));
    return PRESET_CATALOG.filter((p) => !existing.has(productKey(p.brand, p.name))).length;
  }, [initial]);

  const hasFilters = Boolean(q.trim() || brand || cat || sort !== "brand");
  const resetFilters = () => {
    setQ("");
    setBrand("");
    setCat("");
    setSort("brand");
  };

  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? "Без категории";

  const save = () =>
    editing &&
    start(async () => {
      const res = await saveProductAction({ ...editing, id: editing.id || undefined });
      if (!res.ok) return void toast.error(res.error);
      toast.success("Сохранено");
      setEditing(null);
      router.refresh();
    });

  const importPreset = () =>
    start(async () => {
      const res = await importPresetCatalogAction();
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.data.added > 0 ? `Добавлено средств: ${res.data.added}` : "Все средства из прайса уже в каталоге");
      router.refresh();
    });

  const renderRow = (p: CatalogProduct) => {
    const prices = p.variants
      .map((v) => ({ id: v.id, volume: v.volume.trim(), price: formatPrice(v.price) }))
      .filter((v) => v.volume || v.price);

    return (
      <li key={p.id} className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${p.archived ? "opacity-60" : ""}`}>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium leading-snug">{p.name}</p>
            {p.brand && (
              <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                {p.brand}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span className="rounded-sm border px-1.5 py-0.5 text-[11px]">{catName(p.categoryId)}</span>
            {!p.inStock && (
              <span className="rounded-sm bg-amber-500/10 px-1.5 py-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                Нет в наличии
              </span>
            )}
            {p.archived && <span className="text-[11px]">В архиве</span>}
          </div>
        </div>

        <div className="flex items-center gap-3">
          {prices.length > 0 ? (
            <div className="flex flex-col items-end gap-0.5 text-right tabular-nums">
              {prices.map((v) => (
                <div key={v.id} className="text-sm font-medium whitespace-nowrap">
                  {v.volume && <span className="mr-1.5 text-xs font-normal text-muted-foreground">{v.volume}</span>}
                  <span>{v.price || "—"}</span>
                </div>
              ))}
            </div>
          ) : (
            <span className="text-xs text-muted-foreground">Цена не указана</span>
          )}

          <div className="flex shrink-0">
            <Button type="button" variant="ghost" size="icon" className="size-11 sm:size-8" aria-label="Редактировать" onClick={() => { setMode("full"); setEditing(structuredClone(p)); }}>
              <Pencil />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 sm:size-8"
              aria-label={p.archived ? "Вернуть из архива" : "В архив"}
              onClick={() =>
                start(async () => {
                  const r = await archiveProductAction(p.id, !p.archived);
                  if (!r.ok) return void toast.error(r.error);
                  router.refresh();
                })
              }
            >
              {p.archived ? <ArchiveRestore /> : <Archive />}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 text-destructive sm:size-8"
              aria-label={`Удалить средство ${[p.brand, p.name].filter(Boolean).join(" ")}`}
              disabled={pending}
              onClick={() => {
                if (!window.confirm(`Удалить «${[p.brand, p.name].filter(Boolean).join(" ")}» из каталога? Это действие нельзя отменить. Средство останется в уже составленных картах.`)) return;
                start(async () => {
                  const result = await deleteProductAction(p.id);
                  if (!result.ok) return void toast.error(result.error);
                  toast.success("Средство удалено");
                  router.refresh();
                });
              }}
            >
              <Trash2 />
            </Button>
          </div>
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск по названию или бренду" aria-label="Поиск" className="h-11 pl-9 sm:h-8" />
        </div>
        <select aria-label="Бренд" value={brand} onChange={(e) => setBrand(e.target.value)} className="h-11 rounded-md border border-input bg-surface px-2 text-sm sm:h-8">
          <option value="">Все бренды</option>
          {brandOptions.map((b) => (
            <option key={b.value} value={b.value}>
              {b.label} ({b.count})
            </option>
          ))}
        </select>
        <select aria-label="Категория" value={cat} onChange={(e) => setCat(e.target.value)} className="h-11 rounded-md border border-input bg-surface px-2 text-sm sm:h-8">
          <option value="">Все категории</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select aria-label="Сортировка" value={sort} onChange={(e) => setSort(e.target.value as CatalogSort)} className="h-11 rounded-md border border-input bg-surface px-2 text-sm sm:h-8">
          <option value="brand">По бренду</option>
          <option value="name">По названию А–Я</option>
          <option value="price-asc">Сначала дешевле</option>
          <option value="price-desc">Сначала дороже</option>
        </select>
        {missingPresetCount > 0 && (
          <Button type="button" variant="outline" className="h-11 sm:h-8" disabled={pending} onClick={importPreset}>
            {pending ? <Loader2 className="animate-spin" /> : <Download />} Загрузить прайс (+{missingPresetCount})
          </Button>
        )}
        <Button type="button" className="h-11 sm:h-8" onClick={() => { setMode("quick"); setEditing(blank()); }}>
          <Plus /> Добавить средство
        </Button>
      </div>

      {brandOptions.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Быстрый фильтр по брендам">
          <button
            type="button"
            onClick={() => setBrand("")}
            className={`rounded-full border px-3 py-1 text-xs transition-colors ${!brand ? "border-primary bg-primary text-primary-foreground" : "bg-surface text-muted-foreground hover:text-foreground"}`}
          >
            Все ({activeTotal})
          </button>
          {brandOptions.map((b) => {
            const active = brand === b.value;
            return (
              <button
                key={b.value}
                type="button"
                onClick={() => setBrand(active ? "" : b.value)}
                className={`rounded-full border px-3 py-1 text-xs transition-colors ${active ? "border-primary bg-primary text-primary-foreground" : "bg-surface text-muted-foreground hover:text-foreground"}`}
              >
                {b.label} ({b.count})
              </button>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <div className="flex items-center gap-4">
          <span>
            Показано <strong className="font-medium text-foreground">{rows.length}</strong> из {activeTotal}
          </span>
          {hasFilters && (
            <button type="button" onClick={resetFilters} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
              <RotateCcw className="size-3" /> Сбросить фильтры
            </button>
          )}
        </div>
        <label className="flex min-h-11 items-center gap-2 sm:min-h-0">
          <input type="checkbox" className="size-4 accent-primary" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          Показывать архив
        </label>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed p-10 text-center text-sm text-muted-foreground">
          {initial.length === 0 ? "Каталог пуст. Добавьте первое средство или загрузите прайс." : "Ничего не найдено."}
        </p>
      ) : groups ? (
        <div className="space-y-4">
          {groups.map((g) => (
            <section key={g.key} className="overflow-hidden rounded-md border bg-surface">
              <header className="flex items-center justify-between border-b bg-muted/40 px-4 py-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{g.label}</h2>
                <span className="text-xs tabular-nums text-muted-foreground">{g.items.length}</span>
              </header>
              <ul className="divide-y">{g.items.map(renderRow)}</ul>
            </section>
          ))}
        </div>
      ) : (
        <ul className="divide-y rounded-md border bg-surface">{rows.map(renderRow)}</ul>
      )}

      <Sheet open={!!editing} onOpenChange={(o) => !o && !pending && setEditing(null)}>
        <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-lg">
          {editing && (
            <>
              <SheetHeader className="border-b p-4">
                <SheetTitle className="font-serif text-lg">{editing.id ? "Редактирование средства" : "Новое средство"}</SheetTitle>
              </SheetHeader>
              <div className="flex-1 space-y-4 p-4">
                <Segmented value={mode} onChange={setMode} label="Заполнение средства" options={[{ value: "quick", label: "Коротко" }, { value: "full", label: "Подробно" }]} />
                <p className="text-sm text-muted-foreground">
                  {mode === "quick" ? "Название, бренд и цена. Подробности можно добавить позже." : "Категория, объёмы и дополнительные сведения о средстве."}
                </p>
                <Field label="Название *" htmlFor="pr-name">
                  <Input id="pr-name" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="h-11 sm:h-8" />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Бренд" htmlFor="pr-brand">
                    <Input id="pr-brand" value={editing.brand} onChange={(e) => setEditing({ ...editing, brand: e.target.value })} className="h-11 sm:h-8" />
                  </Field>
                  {mode === "full" && <Field label="Категория" htmlFor="pr-cat">
                    <select id="pr-cat" value={editing.categoryId ?? ""} onChange={(e) => setEditing({ ...editing, categoryId: e.target.value || null })} className="h-11 w-full rounded-md border border-input bg-surface px-2 text-sm sm:h-8">
                      <option value="">Без категории</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </Field>}
                </div>
                {mode === "quick" && (
                  <Field label="Цена">
                    <PriceEditor label="Цена" value={editing.variants[0]?.price ?? emptyPrice()} onChange={(price) => setEditing({
                      ...editing,
                      variants: editing.variants.length
                        ? editing.variants.map((v, i) => i === 0 ? { ...v, price } : v)
                        : [{ id: uid(), volume: "", price }],
                    })} />
                    {editing.variants.length > 1 && <p className="text-xs text-muted-foreground">Остальные объёмы и цены сохранены. Их можно изменить в режиме «Подробно».</p>}
                  </Field>
                )}
                {mode === "full" && <>
                <div className="space-y-3">
                  <p className="text-[13px] font-medium">Объёмы и цены</p>
                  {editing.variants.map((v, i) => (
                    <div key={v.id} className="space-y-2 rounded-md border p-3">
                      <div className="flex gap-2">
                        <Input value={v.volume} placeholder="Объём, например 50 мл" aria-label="Объём" onChange={(e) => setEditing({ ...editing, variants: editing.variants.map((x, k) => (k === i ? { ...x, volume: e.target.value } : x)) })} className="h-11 flex-1 sm:h-8" />
                        <Button type="button" variant="ghost" size="icon" className="size-11 sm:size-8" aria-label="Удалить вариант" disabled={editing.variants.length === 1} onClick={() => setEditing({ ...editing, variants: editing.variants.filter((_, k) => k !== i) })}>
                          <Trash2 />
                        </Button>
                      </div>
                      <PriceEditor label={`Вариант ${i + 1}`} value={v.price} onChange={(price) => setEditing({ ...editing, variants: editing.variants.map((x, k) => (k === i ? { ...x, price } : x)) })} />
                    </div>
                  ))}
                  <Button type="button" variant="ghost" size="sm" className="h-11 sm:h-7" disabled={editing.variants.length >= 8} onClick={() => setEditing({ ...editing, variants: [...editing.variants, { id: uid(), volume: "", price: emptyPrice() }] })}>
                    <Plus /> Ещё объём / цена
                  </Button>
                </div>
                <Field label="Описание">
                  <VoiceInput value={editing.description} onChange={(description) => setEditing({ ...editing, description })} rows={3} aria-label="Описание" />
                </Field>
                <Field label="Ссылка на покупку" htmlFor="pr-url">
                  <Input id="pr-url" type="url" inputMode="url" value={editing.url} onChange={(e) => setEditing({ ...editing, url: e.target.value })} placeholder="https://" className="h-11 sm:h-8" />
                </Field>
                <Field label="Ограничения">
                  <VoiceInput value={editing.restrictions} onChange={(restrictions) => setEditing({ ...editing, restrictions })} rows={2} aria-label="Ограничения" />
                </Field>
                <div className="space-y-2">
                  <p className="text-[13px] font-medium">Альтернативы</p>
                  {editing.alternatives.map((a, i) => (
                    <div key={i} className="flex gap-2">
                      <Input value={a.brand} placeholder="Бренд" aria-label="Бренд альтернативы" onChange={(e) => setEditing({ ...editing, alternatives: editing.alternatives.map((x, k) => (k === i ? { ...x, brand: e.target.value } : x)) })} className="h-11 w-32 sm:h-8" />
                      <Input value={a.name} placeholder="Название" aria-label="Название альтернативы" onChange={(e) => setEditing({ ...editing, alternatives: editing.alternatives.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)) })} className="h-11 flex-1 sm:h-8" />
                      <Button type="button" variant="ghost" size="icon" className="size-11 sm:size-8" aria-label="Удалить альтернативу" onClick={() => setEditing({ ...editing, alternatives: editing.alternatives.filter((_, k) => k !== i) })}>
                        <Trash2 />
                      </Button>
                    </div>
                  ))}
                  <Button type="button" variant="ghost" size="sm" className="h-11 sm:h-7" onClick={() => setEditing({ ...editing, alternatives: [...editing.alternatives, { name: "", brand: "" }] })}>
                    <Plus /> Альтернатива
                  </Button>
                </div>
                <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-8">
                  <input type="checkbox" className="size-4 accent-primary" checked={editing.inStock} onChange={(e) => setEditing({ ...editing, inStock: e.target.checked })} />
                  В наличии
                </label>
                </>}
              </div>
              <SheetFooter className="sticky bottom-0 border-t bg-popover p-4">
                <Button type="button" className="h-11 sm:h-8" onClick={save} disabled={pending || editing.name.trim().length < 2}>
                  {pending && <Loader2 className="animate-spin" />} Сохранить
                </Button>
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
