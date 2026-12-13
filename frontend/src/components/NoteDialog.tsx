import { useState } from "react";
import { Grid3x3, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useApiMutation } from "@/hooks/useMe";
import { useOnline } from "@/hooks/useOnline";
import { send } from "@/lib/api";
import { computeBingoStats, fmtDateShort, NOTE_MAX, SHIFT_BINGO_ITEMS, SHIFT_MOODS, SHIFT_NOTE_QUICK_TAGS } from "@/lib/format";
import type { MoodId, ShiftNote, ShiftNoteIn } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function NoteDialog({ day, note, onClose }: { day: string | null; note?: ShiftNote; onClose: () => void }) {
  return (
    <Dialog open={!!day} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="ios-card max-h-[92dvh] w-[calc(100vw-1.5rem)] overflow-x-hidden overflow-y-auto sm:max-w-lg" data-testid="note-dialog">
        {day && <NoteForm day={day} note={note} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function NoteForm({ day, note, onClose }: { day: string; note?: ShiftNote; onClose: () => void }) {
  const online = useOnline();
  const [mood, setMood] = useState<MoodId | null>(note?.mood ?? null);
  const [text, setText] = useState(note?.text ?? "");
  const [tags, setTags] = useState<string[]>(note?.tags ?? []);
  const [bingo, setBingo] = useState<number[]>(note?.bingo?.length ? note.bingo : [25]);
  const [showBingo, setShowBingo] = useState(false);
  const stats = computeBingoStats(bingo);
  const opts = { invalidate: [["notes"]], onDone: onClose };
  const save = useApiMutation((b: ShiftNoteIn) => send<ShiftNote>("PUT", `/notes/${day}`, b), { ...opts, success: () => `Zapisano notatkę z ${fmtDateShort(day)}` });
  const del = useApiMutation(() => send<{ date: string }>("DELETE", `/notes/${day}`), { ...opts, success: () => "Usunięto notatkę" });
  const toggleTag = (t: string) => setTags((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t]));
  const toggleNum = (n: number) => n !== 25 && setBingo((s) => (s.includes(n) ? s.filter((x) => x !== n) : [...s, n]));
  const busy = save.isPending || del.isPending;

  return (
    <div className="space-y-4" data-testid="note-form">
      <DialogHeader>
        <DialogTitle>Notatka po zmianie</DialogTitle>
        <DialogDescription>{fmtDateShort(day)}</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-3 gap-2" data-testid="note-moods">
        {SHIFT_MOODS.map((m) => (
          <button key={m.id} type="button" onClick={() => setMood(mood === m.id ? null : m.id)} data-testid={`note-mood-${m.id}`}
            className={cn("flex flex-col items-center gap-0.5 rounded-2xl border px-2 py-2 text-xs font-semibold transition-colors duration-150",
              mood === m.id ? m.cls : "border-white/10 bg-black/40 text-zinc-400")}>
            <span className="text-xl">{m.emoji}</span>{m.label}
          </button>
        ))}
      </div>
      <div>
        <Textarea rows={3} maxLength={NOTE_MAX} value={text} onChange={(e) => setText(e.target.value)} placeholder="Jak było na zmianie?" className="bg-black/40" data-testid="note-text-input" />
        <p className="mt-1 text-right text-[10px] text-zinc-500" data-testid="note-char-counter">{text.length}/{NOTE_MAX}</p>
      </div>
      <div className="flex flex-wrap gap-1.5" data-testid="note-tags">
        {SHIFT_NOTE_QUICK_TAGS.map((t) => (
          <button key={t} type="button" onClick={() => toggleTag(t)} data-testid={`note-tag-${t.slice(1)}`}
            className={cn("rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors duration-150", tags.includes(t) ? "border-accent-app bg-accent-soft text-white" : "border-white/10 bg-black/40 text-zinc-400")}>
            {t}
          </button>
        ))}
      </div>
      <button type="button" onClick={() => setShowBingo((v) => !v)} data-testid="note-bingo-toggle"
        className="flex w-full items-center justify-between rounded-2xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm font-semibold">
        <span className="flex items-center gap-2"><Grid3x3 className="size-4 text-accent-app" /> Bingo zmiany</span>
        <span className="text-xs text-zinc-400" data-testid="note-bingo-summary">{stats.nums.length}/49 · linie: {stats.lines}{stats.lines > 0 && " 🎉"}</span>
      </button>
{showBingo && (
        <div className="grid grid-cols-7 gap-0.5 sm:gap-1" data-testid="bingo-grid">
          {SHIFT_BINGO_ITEMS.map((b) => {
            const on = stats.nums.includes(b.num);
            return (
              <button key={b.num} type="button" title={b.label} onClick={() => toggleNum(b.num)} data-testid={`bingo-cell-${b.num}`}
                className={cn("flex min-h-[52px] items-center justify-center overflow-hidden rounded-md border p-0.5 text-center text-[7px] leading-[1.08] font-semibold break-words hyphens-auto transition-colors duration-150 sm:aspect-square sm:min-h-0 sm:rounded-lg sm:p-1 sm:text-[9px] sm:leading-tight",
                  stats.winning.has(b.num) ? "border-amber-400 bg-amber-400/25 text-amber-100 shadow-[0_0_8px_rgba(251,191,36,0.3)]"
                    : b.isFree ? "border-ios-green bg-ios-green/25 text-white" : on ? "border-accent-app bg-accent-soft text-white" : "border-white/10 bg-black/40 text-zinc-400",
                  b.isFree && "cursor-default")}>
                {b.isFree ? "FREE" : b.label}
              </button>
            );
          })}
        </div>
      )}
      <DialogFooter className="flex-row justify-between gap-2">
        {note ? (
          <Button variant="ghost" disabled={busy || !online} onClick={() => del.mutate(undefined)} data-testid="note-delete-button"><Trash2 className="size-4" /> Usuń</Button>
        ) : <span />}
        <Button disabled={busy || !online} onClick={() => save.mutate({ mood, text: text.trim(), tags, bingo: stats.nums })} data-testid="note-save-button">
          {save.isPending && <Loader2 className="size-4 animate-spin" />} Zapisz
        </Button>
      </DialogFooter>
    </div>
  );
}
