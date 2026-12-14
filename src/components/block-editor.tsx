"use client";
import { useState } from "react";
import { ArrowDown, ArrowUp, Copy, List, Mic, MoreHorizontal, Plus, Trash2, Type } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { Proofread } from "@/components/proofread";
import { TemplateBar, type InsertMode } from "@/components/template-bar";
import type { TemplateKind } from "@/lib/templates";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { VoiceInput } from "@/components/voice-input";
import { BLOCK_LABEL, BLOCK_TYPES, Block, mkBlock, type BlockType } from "@/lib/schemas/card";
import { uid } from "@/lib/schemas/common";
import { cn } from "@/lib/utils";

export interface BlockEditorProps {
  blocks: Block[];
  onChange: (next: Block[]) => void;
  label: string;
  templateKind?: TemplateKind;
  onPickImage?: (done: (assetId: string) => void) => void;
}

const move = <T,>(list: T[], from: number, to: number): T[] => {
  if (to < 0 || to >= list.length) return list;
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
};

export function BlockEditor({ blocks, onChange, label, templateKind, onPickImage }: BlockEditorProps) {
  const set = (index: number, patch: Partial<Block>) => onChange(blocks.map((block, i) => i === index ? { ...block, ...patch } : block));
  // The block added last gets the caret (and the microphone, for «Надиктовать»): one tap to start writing.
  const [fresh, setFresh] = useState<{ id: string; mic: boolean } | null>(null);
  const add = (type: BlockType, mic = false) => {
    const block = mkBlock(type);
    setFresh({ id: block.id, mic });
    onChange([...blocks, block]);
  };
  return <div className="space-y-3" role="group" aria-label={label}>
    {blocks.length === 0 && <p className="rounded-md border border-dashed p-3 text-center text-sm text-muted-foreground">Пока пусто. Надиктуйте, напишите текст или возьмите из библиотеки.</p>}
    {blocks.map((block, index) => <div key={block.id} className="rounded-md border bg-surface">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-1.5"><span className="text-xs font-medium text-muted-foreground">{BLOCK_LABEL[block.type]}</span><div className="flex items-center">
        <IconBtn label="Выше" onClick={() => onChange(move(blocks, index, index - 1))} disabled={index === 0}><ArrowUp /></IconBtn>
        <IconBtn label="Ниже" onClick={() => onChange(move(blocks, index, index + 1))} disabled={index === blocks.length - 1}><ArrowDown /></IconBtn>
        <IconBtn label="Дублировать" onClick={() => { const copy = structuredClone(block); copy.id = uid(); const next = [...blocks]; next.splice(index + 1, 0, copy); onChange(next); }}><Copy /></IconBtn>
        <IconBtn label="Удалить блок" onClick={() => onChange(blocks.filter((_, i) => i !== index))} danger><Trash2 /></IconBtn>
      </div></div>
      <div className="p-3"><BlockBody block={block} label={`${label}, блок ${index + 1}`} onChange={(patch) => set(index, patch)} onPickImage={onPickImage} autoFocus={fresh?.id === block.id} autoMic={fresh?.id === block.id && fresh.mic} /></div>
    </div>)}
    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      <Button type="button" className="h-12 sm:h-8" onClick={() => add("p", true)} aria-label="Надиктовать новый абзац"><Mic /> Надиктовать</Button>
      <Button type="button" variant="outline" className="h-12 sm:h-8" onClick={() => add("p")}><Type /> Написать текст</Button>
      <Button type="button" variant="outline" className="h-12 sm:h-8" onClick={() => add("ul")}><List /> Список</Button>
      <DropdownMenu><DropdownMenuTrigger render={<Button type="button" variant="outline" className="h-12 sm:h-8" />}><MoreHorizontal /> Другой блок</DropdownMenuTrigger><DropdownMenuContent align="start">{BLOCK_TYPES.map((type) => <DropdownMenuItem key={type} onClick={() => add(type)} className="min-h-11">{BLOCK_LABEL[type]}</DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu>
      {templateKind && <TemplateBar kind={templateKind} canSave={blocks.length > 0} getBody={() => blocks} onInsert={(body, mode: InsertMode = "append") => {
        const parsed = z.array(Block).safeParse(body);
        if (!parsed.success) return void toast.error("Материал не подходит к этому разделу");
        const copy = parsed.data.map((item) => ({ ...item, id: uid(), items: [...item.items], rows: item.rows.map((row) => [...row]) }));
        onChange(mode === "replace" ? copy : [...blocks, ...copy]);
        toast.success(mode === "replace" ? "Текст заменён — проверьте и отредактируйте его" : "Вставлена копия — проверьте текст");
      }} />}
    </div>
  </div>;
}

function IconBtn({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className={cn("grid size-11 place-items-center rounded text-muted-foreground transition-colors enabled:hover:bg-secondary disabled:opacity-30 sm:size-8 [&_svg]:size-4", danger && "enabled:hover:text-destructive")}>{children}</button>;
}

function BlockBody({ block, label, onChange, onPickImage, autoFocus, autoMic }: { block: Block; label: string; onChange: (patch: Partial<Block>) => void; onPickImage?: BlockEditorProps["onPickImage"]; autoFocus?: boolean; autoMic?: boolean }) {
  switch (block.type) {
    case "h": return <VoiceInput multiline={false} value={block.text} onChange={(text) => onChange({ text })} placeholder="Заголовок" aria-label={label} autoFocus={autoFocus} />;
    case "p": return <VoiceInput format value={block.text} onChange={(text) => onChange({ text })} rows={4} placeholder={autoMic ? "Говорите — текст появится здесь" : "Текст"} aria-label={label} autoFocus={autoFocus} autoMic={autoMic} />;
    case "note":
    case "custom": return <div className="space-y-2"><Input value={block.title} onChange={(event) => onChange({ title: event.target.value })} placeholder={block.type === "note" ? "Заголовок примечания (необязательно)" : "Название блока"} aria-label={`${label}: заголовок`} className="h-11 sm:h-8" /><Proofread value={block.title} onChange={(title) => onChange({ title })} /><VoiceInput format value={block.text} onChange={(text) => onChange({ text })} rows={4} placeholder={block.type === "note" ? "Текст примечания" : "Содержимое"} aria-label={label} /></div>;
    case "ul":
    case "ol": return <ListBody block={block} label={label} onChange={onChange} autoFocus={autoFocus} />;
    case "table": return <TableBody block={block} label={label} onChange={onChange} />;
    case "img": return <div className="space-y-2"><div className="flex items-center gap-3 text-sm"><span className={cn(block.assetId ? "text-foreground" : "text-muted-foreground")}>{block.assetId ? "Изображение выбрано" : "Изображение не выбрано"}</span>{onPickImage && <Button type="button" variant="outline" size="sm" className="h-11 sm:h-7" onClick={() => onPickImage((assetId) => onChange({ assetId }))}>{block.assetId ? "Заменить" : "Выбрать"}</Button>}</div><Input value={block.caption} onChange={(event) => onChange({ caption: event.target.value })} placeholder="Подпись (необязательно)" aria-label={`${label}: подпись`} className="h-11 sm:h-8" /><Proofread value={block.caption} onChange={(caption) => onChange({ caption })} /></div>;
  }
}

function ListBody({ block, label, onChange, autoFocus }: { block: Block; label: string; onChange: (patch: Partial<Block>) => void; autoFocus?: boolean }) {
  const items = block.items.length ? block.items : [""];
  const setItem = (index: number, value: string) => onChange({ items: items.map((item, i) => i === index ? value : item) });
  return <ol className="space-y-2">{items.map((item, index) => <li key={index} className="flex items-start gap-2"><span className="mt-2.5 w-6 shrink-0 text-right text-sm text-muted-foreground">{block.type === "ol" ? `${index + 1}.` : "•"}</span><div className="min-w-0 flex-1"><VoiceInput format multiline={false} value={item} onChange={(value) => setItem(index, value)} placeholder={`Пункт ${index + 1}`} aria-label={`${label}: пункт ${index + 1}`} autoFocus={autoFocus && index === 0} /></div><IconBtn label="Удалить пункт" danger onClick={() => onChange({ items: items.filter((_, i) => i !== index) })} disabled={items.length === 1}><Trash2 /></IconBtn></li>)}<li><Button type="button" variant="ghost" size="sm" className="h-11 sm:h-7" onClick={() => onChange({ items: [...items, ""] })}><Plus /> Пункт</Button></li></ol>;
}

function TableBody({ block, label, onChange }: { block: Block; label: string; onChange: (patch: Partial<Block>) => void }) {
  const [active, setActive] = useState<[number, number] | null>(null);
  const cols = Math.max(2, block.rows[0]?.length ?? 2);
  const rows = block.rows.length ? block.rows : [Array(cols).fill("")];
  const setCell = (r: number, c: number, value: string) => onChange({ rows: rows.map((row, ri) => ri === r ? row.map((cell, ci) => ci === c ? value : cell) : row) });
  return <div className="space-y-2"><Input value={block.title} onChange={(event) => onChange({ title: event.target.value })} placeholder="Название таблицы (необязательно)" aria-label={`${label}: название таблицы`} className="h-11 sm:h-8" /><Proofread value={block.title} onChange={(title) => onChange({ title })} /><div className="space-y-1.5 overflow-x-auto">{rows.map((row, r) => <div key={r} className="flex gap-1.5">{Array.from({ length: cols }, (_, c) => <Input key={c} value={row[c] ?? ""} onChange={(event) => setCell(r, c, event.target.value)} onFocus={() => setActive([r, c])} aria-label={`${label}: строка ${r + 1}, столбец ${c + 1}`} className={cn("h-11 min-w-28 flex-1 sm:h-8", r === 0 && block.header && "font-semibold")} />)}<IconBtn label="Удалить строку" danger disabled={rows.length === 1} onClick={() => onChange({ rows: rows.filter((_, ri) => ri !== r) })}><Trash2 /></IconBtn></div>)}</div>{active && rows[active[0]]?.[active[1]] !== undefined && <Proofread key={active.join("-")} value={rows[active[0]][active[1]]} onChange={(value) => setCell(active[0], active[1], value)} />}<div className="flex flex-wrap gap-2"><Button type="button" variant="ghost" size="sm" className="h-11 sm:h-7" onClick={() => onChange({ rows: [...rows, Array(cols).fill("")] })}><Plus /> Строка</Button><Button type="button" variant="ghost" size="sm" className="h-11 sm:h-7" disabled={cols >= 6} onClick={() => onChange({ rows: rows.map((row) => [...row, ""]) })}><Plus /> Столбец</Button><Button type="button" variant="ghost" size="sm" className="h-11 sm:h-7" disabled={cols <= 2} onClick={() => onChange({ rows: rows.map((row) => row.slice(0, -1)) })}>Убрать столбец</Button><label className="flex min-h-11 items-center gap-2 text-xs text-muted-foreground sm:min-h-7"><input type="checkbox" checked={block.header} onChange={(event) => onChange({ header: event.target.checked })} className="size-4 accent-primary" />Первая строка — заголовок</label></div></div>;
}

export function useBlocks(initial: Block[] = []) { return useState<Block[]>(initial); }
