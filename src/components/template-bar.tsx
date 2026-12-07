"use client";
import { useCallback, useEffect, useState } from "react";
import { Library, Loader2, Save, Star } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getTemplateAction, listTemplatesAction, saveTemplateAction, toggleFavoriteAction, type TemplateItem } from "@/app/(app)/templates/actions";
import { searchPastLibraryAction } from "@/app/(app)/templates/past-actions";
import { BLOCK_KINDS, TEMPLATE_LABEL, type TemplateKind } from "@/lib/templates";
import type { PastLibraryFragment } from "@/lib/templates/past-library";
import { cn } from "@/lib/utils";

export type InsertMode = "append" | "replace";

export function TemplateBar({ kind, getBody, onInsert, canSave = true }: {
  kind: TemplateKind;
  getBody: () => unknown;
  onInsert: (body: unknown, mode?: InsertMode) => void;
  canSave?: boolean;
}) {
  const [pick, setPick] = useState(false);
  const [save, setSave] = useState(false);
  return <>
    <Button type="button" variant="outline" className="h-11 sm:h-8" onClick={() => setPick(true)}><Library /> Из библиотеки</Button>
    {canSave && <Button type="button" variant="outline" className="h-11 sm:h-8" onClick={() => setSave(true)}><Save /> Сохранить как шаблон</Button>}
    {pick && <PickerDialog kind={kind} currentBody={getBody()} onClose={() => setPick(false)} onInsert={onInsert} />}
    {save && <SaveDialog kind={kind} body={getBody()} onClose={() => setSave(false)} />}
  </>;
}

function hasContent(value: unknown): boolean {
  if (typeof value === "string") return !!value.trim();
  if (typeof value === "number" || typeof value === "boolean") return false;
  if (Array.isArray(value)) return value.some(hasContent);
  if (value && typeof value === "object") return Object.entries(value as Record<string, unknown>)
    .some(([key, child]) => !["id", "assetId", "productId", "illustrationId"].includes(key) && hasContent(child));
  return false;
}

function PickerDialog({ kind, currentBody, onClose, onInsert }: {
  kind: TemplateKind;
  currentBody: unknown;
  onClose: () => void;
  onInsert: (body: unknown, mode?: InsertMode) => void;
}) {
  const [tab, setTab] = useState<"templates" | "past">("templates");
  const [q, setQ] = useState("");
  const [items, setItems] = useState<TemplateItem[] | null>(null);
  const [past, setPast] = useState<PastLibraryFragment[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<unknown>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const hasPast = BLOCK_KINDS.includes(kind);
  const needsChoice = hasContent(currentBody);

  const load = useCallback(async () => {
    try {
      if (tab === "templates") {
        setItems(null);
        const result = await listTemplatesAction({ kind, q });
        if (result.ok) setItems(result.data);
        else toast.error(result.error);
      } else {
        setPast(null);
        const result = await searchPastLibraryAction(kind, q);
        if (result.ok) setPast(result.data);
        else toast.error(result.error);
      }
    } catch {
      if (tab === "templates") setItems([]);
      else setPast([]);
      toast.error("Не удалось загрузить библиотеку. Проверьте соединение и повторите попытку.");
    }
  }, [tab, kind, q]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 200);
    return () => clearTimeout(timer);
  }, [load]);

  const choose = (body: unknown) => {
    if (needsChoice) setPending(body);
    else {
      onInsert(body, "append");
      onClose();
    }
  };
  const insert = (mode: InsertMode) => {
    if (pending !== null) onInsert(pending, mode);
    setPending(null);
    onClose();
  };

  return <Dialog open onOpenChange={(open) => !open && onClose()}>
    <DialogContent className="max-h-[90dvh] max-w-xl grid-rows-[auto_auto_minmax(0,1fr)] gap-3 overflow-hidden sm:max-w-xl">
      <DialogHeader>
        <DialogTitle className="text-lg">Библиотека: {TEMPLATE_LABEL[kind]}</DialogTitle>
        <DialogDescription>Вставляется копия. Проверьте текст и отредактируйте под этого пациента.</DialogDescription>
      </DialogHeader>
      {hasPast && <div role="tablist" className="grid grid-cols-2 border-b text-sm">{([
        ["templates", "Шаблоны"], ["past", "Из прошлых карт"],
      ] as const).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => { setTab(key); setPending(null); }} className={cn("min-h-11 border-b-2", tab === key ? "border-primary font-medium text-primary" : "border-transparent text-muted-foreground")}>{label}</button>)}</div>}
      <Input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Поиск по тексту" aria-label="Поиск" className="h-11 sm:h-8" />
      <div className="min-h-0 overflow-y-auto overscroll-contain [touch-action:pan-y]">
        {pending !== null ? <div className="space-y-3 rounded-md border bg-surface p-4" role="alertdialog" aria-label="Текст уже заполнен">
          <p className="text-sm font-medium">Поле уже содержит текст. Как вставить выбранный материал?</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="button" className="min-h-11 flex-1" onClick={() => insert("append")}>Добавить к существующему тексту</Button>
            <Button type="button" variant="outline" className="min-h-11 flex-1" onClick={() => insert("replace")}>Заменить существующий текст</Button>
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => setPending(null)}>Отменить</Button>
          </div>
        </div> : tab === "templates" ? (items === null ? <Loading /> : items.length === 0 ? <Empty>Шаблонов в этом разделе не найдено.</Empty> : <ul className="divide-y rounded-md border">{items.map((item) => <li key={item.id} className="flex items-start gap-2 p-3">
          <button type="button" aria-label={item.favorite ? "Убрать из избранного" : "В избранное"} className="grid size-11 shrink-0 place-items-center text-muted-foreground hover:text-primary sm:size-8" onClick={async () => { const result = await toggleFavoriteAction(item.id); if (!result.ok) toast.error(result.error); else void load(); }}><Star className={cn("size-4", item.favorite && "fill-primary text-primary")} /></button>
          <button type="button" disabled={busy === item.id} className="min-w-0 flex-1 text-left" onClick={async () => { setBusy(item.id); const result = await getTemplateAction(item.id); setBusy(null); if (!result.ok) return void toast.error(result.error); choose(result.data.body); }}><p className="text-sm font-medium">{item.title}</p><p className="line-clamp-2 whitespace-pre-wrap text-xs text-muted-foreground">{item.preview}</p></button>
          {busy === item.id && <Loader2 className="mt-2 size-4 animate-spin" />}
        </li>)}</ul>) : (past === null ? <Loading /> : past.length === 0 ? <Empty>В этом разделе нет подтверждённых материалов. Утверждённые импорты PDF также доступны после проверки.</Empty> : <ul className="divide-y rounded-md border">{past.map((fragment) => <li key={fragment.id}>
          <button type="button" className="w-full p-3 text-left hover:bg-secondary/60" onClick={() => choose(fragment.blocks)}><span className="flex items-center justify-between gap-2"><span className="text-xs text-muted-foreground">{fragment.section}</span><time className="text-xs text-muted-foreground" dateTime={fragment.approvedAt}>{new Date(fragment.approvedAt).toLocaleDateString("ru-RU")}</time></span><p className={cn("mt-1 whitespace-pre-wrap text-sm", expanded === fragment.id ? "" : "line-clamp-3")}>{fragment.text}</p></button>
          <button type="button" className="px-3 pb-2 text-xs text-primary underline" aria-expanded={expanded === fragment.id} onClick={() => setExpanded(expanded === fragment.id ? null : fragment.id)}>{expanded === fragment.id ? "Свернуть" : "Показать полностью"}</button>
        </li>)}</ul>)}
      </div>
    </DialogContent>
  </Dialog>;
}

function Loading() { return <p className="p-6 text-center text-sm text-muted-foreground"><Loader2 className="mr-2 inline size-4 animate-spin" />Загрузка…</p>; }
function Empty({ children }: { children: React.ReactNode }) { return <p className="p-6 text-center text-sm text-muted-foreground">{children}</p>; }

function SaveDialog({ kind, body, onClose }: { kind: TemplateKind; body: unknown; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  return <Dialog open onOpenChange={(open) => !open && !busy && onClose()}><DialogContent>
    <DialogHeader><DialogTitle className="text-lg">Сохранить как шаблон</DialogTitle><DialogDescription>Раздел «{TEMPLATE_LABEL[kind]}». В шаблон не должно попадать имя пациента и другие персональные данные — проверьте содержимое. Текст из шаблона нужно проверять заново для каждого пациента.</DialogDescription></DialogHeader>
    <Input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Название шаблона" aria-label="Название шаблона" className="h-11 sm:h-8" />
    <DialogFooter><Button type="button" variant="outline" onClick={onClose} disabled={busy} className="h-11 sm:h-8">Отмена</Button><Button type="button" className="h-11 sm:h-8" disabled={busy || title.trim().length < 2} onClick={async () => { setBusy(true); const result = await saveTemplateAction({ kind, title, body }); setBusy(false); if (!result.ok) return void toast.error(result.error); toast.success(result.data.duplicate ? "Такой шаблон уже есть в библиотеке" : "Шаблон сохранён"); onClose(); }}>{busy && <Loader2 className="animate-spin" />} Сохранить</Button></DialogFooter>
  </DialogContent></Dialog>;
}
