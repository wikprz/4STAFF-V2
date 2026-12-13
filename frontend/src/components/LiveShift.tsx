// Live shift card 1:1 with the original renderLiveShiftBanner(): live hour corrections, "Nie idę",
// hand-added shifts ("+ Dodaj do kafelka" / "DODATKOWA ZMIANA"), note preview and "Razem z …" chips.
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useApiMutation } from "@/hooks/useMe";
import { useOnline } from "@/hooks/useOnline";
import { send } from "@/lib/api";
import { dateKey, fmtCountdown, fmtDateShort, fmtHM, fmtPLN, hhmm, SHIFT_MOODS } from "@/lib/format";
import { shiftTimestamps, type Overlap } from "@/lib/metrics";
import type { GirAttendance, GirShiftDay, LiveOverrideIn, LiveState, ManualShiftIn, ShiftNote } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface LiveItem {
  id: string; dateKey: string; startMs: number; endMs: number; start: string; end: string; origStart: string; origEnd: string;
  isManual: boolean; isEdited: boolean; isOvertime: boolean; job: string; jobColor: string;
}

const chip = "rounded-lg border px-2 py-1 text-[11px] font-bold whitespace-nowrap transition-colors duration-150";

/** Original LIVE card selection: running (incl. 12h "nalicza" after the planned end until GIR records it) or the next one. */
function pickLive(shiftDays: GirShiftDay[], attendance: GirAttendance[], live: LiveState | undefined, own: boolean, today: string, now: number) {
  const worked = new Set(attendance.map((r) => dateKey(r.BusinessDate || r.EntryDate)));
  const scheduled = new Set(
    shiftDays
      .filter((d) => Array.isArray(d.Shifts) && d.Shifts.length > 0)
      .map((d) => dateKey(d.BusinessDate)),
  );
  const ov = new Map((own ? live?.overrides ?? [] : []).map((o) => [o.date, o]));
  const sources: { day: string; id: string; s: string; e: string; job: string; color: string; manual: boolean }[] = [];
  for (const d of shiftDays) for (const s of d.Shifts ?? [])
    sources.push({ day: dateKey(d.BusinessDate), id: String(s.Id), s: s.StartDate, e: s.EndDate, job: s.JobAbbr || s.JobDescription || "ZMIANA", color: s.JobColor || "#8B2CF5", manual: false });
  if (own) for (const m of live?.manual ?? []) {
    // GIR recorded attendance or an official shift on that day → the hand-added shift is no longer needed
    if (worked.has(m.date) || scheduled.has(m.date)) continue;
    const ts = shiftTimestamps(m.date, m.start_time, m.end_time);
    if (ts) sources.push({ day: m.date, id: `manual-${m.date}`, s: `${m.date}T${m.start_time}:00`, e: new Date(ts.endMs).toISOString(), job: `DODANA · ${m.label || "ZASTĘPSTWO"}`, color: "#30D158", manual: true });
  }
  let active: LiveItem | null = null, next: LiveItem | null = null, absentToday: LiveItem | null = null;
  const all: LiveItem[] = [];
  for (const src of sources) {
    const o = src.manual ? undefined : ov.get(src.day);
    const origStart = hhmm(src.s), origEnd = src.manual ? (live?.manual.find((m) => m.date === src.day)?.end_time ?? hhmm(src.e)) : hhmm(src.e);
    const base = { id: src.id, dateKey: src.day, origStart, origEnd, isManual: src.manual, job: src.job, jobColor: src.color };
    if (o?.absent) {
      if (src.day === today && !absentToday) absentToday = { ...base, startMs: 0, endMs: 0, start: origStart, end: origEnd, isEdited: false, isOvertime: false };
      continue;
    }
    let startMs = new Date(src.s).getTime(), endMs = new Date(src.e).getTime(), start = origStart, end = origEnd;
    if (o) {
      const ts = shiftTimestamps(src.day, o.start_time, o.end_time);
      if (ts) [startMs, endMs, start, end] = [ts.startMs, ts.endMs, o.start_time, o.end_time];
    }
    if (isNaN(startMs) || isNaN(endMs) || endMs <= startMs) continue;
    all.push({ ...base, startMs, endMs, start, end, isEdited: !!o, isOvertime: false });
  }
  all.sort((a, b) => a.startMs - b.startMs);
  for (const item of all) {
    const recorded = worked.has(item.dateKey);
    const last = !all.some((x) => x !== item && x.dateKey === item.dateKey && x.startMs >= item.endMs);
    item.isOvertime = last && !recorded && item.startMs <= now && now >= item.endMs && now - item.endMs <= 12 * 3600_000;
    if (!recorded && ((item.startMs <= now && item.endMs > now) || item.isOvertime)) {
      if (!active || item.startMs < active.startMs) active = item;
    } else if (item.startMs > now && (!next || item.startMs < next.startMs)) next = item;
  }
  const dayParts = (day: string) => all.filter((x) => x.dateKey === day);
  return { active, next, absentToday, dayParts };
}

export function LiveCard(p: {
  shiftDays: GirShiftDay[]; attendance: GirAttendance[]; live?: LiveState; own: boolean; today: string; now: number;
  rate: number; hidePay?: boolean; hideHours?: boolean; notes: Map<string, ShiftNote>; notesEnabled: boolean;
  overlapsFor: (day: string) => Overlap[]; onNote: (day: string) => void; onColleagues: (day: string) => void;
}) {
  const online = useOnline();
  const [edit, setEdit] = useState<LiveItem | null>(null);
  const [manualDay, setManualDay] = useState<string | null>(null);
  const { active, next, absentToday, dayParts } = pickLive(p.shiftDays, p.attendance, p.live, p.own, p.today, p.now);
  const setOv = useApiMutation(({ day, body }: { day: string; body: LiveOverrideIn; msg: string }) => send<LiveState>("PUT", `/live/overrides/${day}`, body),
    { success: (_d, v) => v.msg, invalidate: [["live"]] });
  const delOv = useApiMutation(({ day }: { day: string; msg: string }) => send<LiveState>("DELETE", `/live/overrides/${day}`), { success: (_d, v) => v.msg, invalidate: [["live"]] });
  const delManual = useApiMutation((day: string) => send<LiveState>("DELETE", `/live/manual/${day}`), { success: () => "Usunięto zmianę z kafelka", invalidate: [["live"]] });
  const busy = setOv.isPending || delOv.isPending || delManual.isPending || !online;
  const absent = (t: LiveItem) => setOv.mutate({ day: t.dateKey, body: { absent: true, start_time: t.origStart, end_time: t.origEnd }, msg: `Usunięto zmianę z dnia ${fmtDateShort(t.dateKey)}` });
  const restoreToday = () => absentToday && delOv.mutate({ day: absentToday.dateKey, msg: "Przywrócono dzisiejszą zmianę z Girstaff" });
  const target = active ?? next;

  const addBtn = p.own && (
    <div className="mt-2 mb-4 flex justify-end">
      <button type="button" onClick={() => setManualDay(p.today)} data-testid="live-add-manual-button"
        className="inline-flex items-center gap-1.5 rounded-xl border border-ios-green/40 bg-ios-green/20 px-3 py-1.5 text-[12px] font-bold text-ios-green transition-transform duration-150 hover:bg-ios-green/30 active:scale-95">
        + Dodaj do kafelka
      </button>
    </div>
  );
  const dialogs = p.own && (
    <>
      <LiveEditDialog item={edit} live={p.live} onClose={() => setEdit(null)} />
      <ManualShiftDialog day={manualDay} live={p.live} onClose={() => setManualDay(null)} />
    </>
  );

  if (!target && absentToday) {
    return (
      <>
        <div role="button" tabIndex={0} onClick={() => setEdit(absentToday)} className="ios-card space-y-2 rounded-3xl border border-ios-red/30 p-4" data-testid="live-shift-card">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[12px] font-extrabold tracking-wider text-ios-red uppercase"><span className="size-2.5 rounded-full bg-ios-red" />Nie ma Cię dziś w pracy</span>
            <button type="button" disabled={busy} onClick={(e) => { e.stopPropagation(); restoreToday(); }} className={cn(chip, "border-ios-red/30 bg-ios-red/15 text-ios-red hover:bg-ios-red/25")} data-testid="live-restore-button">Cofnij</button>
          </div>
          <p className="text-[12px] text-zinc-400">Zmiana {fmtDateShort(absentToday.dateKey)} ({absentToday.origStart} – {absentToday.origEnd}) została wyłączona z licznika na żywo.</p>
        </div>
        {addBtn}{dialogs}
      </>
    );
  }
  if (!target) return <>{addBtn}{dialogs}</>;

  const note = p.notesEnabled ? p.notes.get(target.dateKey) : undefined;
  const mood = note ? SHIFT_MOODS.find((m) => m.id === note.mood) : undefined;
  const overlaps = p.overlapsFor(target.dateKey);
  const controls = (
    <div className="flex flex-wrap items-center gap-1.5">
      {p.own && (
        <>
          <button type="button" disabled={busy} onClick={(e) => { e.stopPropagation(); setEdit(target); }} className={cn(chip, "border-white/10 bg-white/[0.08] text-zinc-200 hover:bg-white/15")} data-testid="live-edit-button">✏️ Godziny</button>
          {target.isManual
            ? <button type="button" disabled={busy} onClick={(e) => { e.stopPropagation(); delManual.mutate(target.dateKey); }} className={cn(chip, "border-ios-red/30 bg-ios-red/15 text-ios-red hover:bg-ios-red/25")} data-testid="live-delete-manual-button">🗑️ Usuń</button>
            : <button type="button" disabled={busy} title="Oznacz nieobecność na tej zmianie" onClick={(e) => { e.stopPropagation(); absent(target); }} className={cn(chip, "border-ios-red/30 bg-ios-red/15 text-ios-red hover:bg-ios-red/25")} data-testid="live-absent-button">🚫 Nie idę</button>}
        </>
      )}
      {p.own && p.notesEnabled && (
        <button type="button" onClick={(e) => { e.stopPropagation(); p.onNote(target.dateKey); }} className={cn(chip, "border-amber-400/30 bg-amber-400/15 text-amber-300 hover:bg-amber-400/25")} data-testid="live-note-button">{note ? "Notatka" : "+ Notatka"}</button>
      )}
    </div>
  );
  const parts = dayParts(target.dateKey);
  const multi = parts.length > 1;
  const meta = (
    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-zinc-400">
      <span data-testid="live-shift-range">{fmtDateShort(target.dateKey)} · {multi ? parts.map((x) => `${x.start} – ${x.end}`).join(" / ") : `${target.start} – ${target.end}`}</span>
      {target.isEdited && <span className="rounded border border-ios-orange/30 bg-ios-orange/20 px-1.5 py-0.5 text-[10px] font-bold text-ios-orange" data-testid="live-edited-tag">skorygowano</span>}
      {active?.isOvertime && <span className="rounded border border-emerald-500/30 bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">po planowanym końcu · {p.hideHours ? "•••" : fmtHM((p.now - active.startMs) / 1000)}</span>}
      {(multi ? parts : [target]).map((x) => <span key={x.id} className="rounded px-1.5 py-0.5 text-[10px] font-bold text-white uppercase" style={{ backgroundColor: x.jobColor }}>{x.job}</span>)}
    </div>
  );
  const partsRow = multi && (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px]" data-testid="live-day-parts">
      {parts.map((x, i) => {
        const gap = i > 0 ? Math.round((x.startMs - parts[i - 1]!.endMs) / 60000) : null;
        const cur = x.id === target.id, done = x.endMs <= p.now && !cur;
        return (
          <span key={x.id} className="contents">
            {gap !== null && (
              <span className="rounded-md border border-amber-400/25 bg-amber-400/10 px-2 py-0.5 font-semibold text-amber-300" data-testid={`live-break-${i}`}>
                {gap > 0 ? `☕ przerwa ${parts[i - 1]!.end}–${x.start} · ${fmtHM(gap * 60)}` : "bez przerwy"}
              </span>
            )}
            <span className={cn("rounded-md border px-2 py-0.5 font-bold font-tabular", cur ? "border-accent-app/50 bg-accent-soft text-white" : done ? "border-white/[0.06] bg-white/[0.03] text-zinc-500 line-through" : "border-white/10 bg-white/[0.06] text-zinc-300")}>
              {x.start}–{x.end} {x.job}
            </span>
          </span>
        );
      })}
    </div>
  );
  const extras = (
    <>
      {partsRow}
      {note && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/10 px-2.5 py-1.5 text-[11px]" data-testid="live-note-preview">
          <span className="shrink-0 font-bold text-amber-300">{mood ? `${mood.emoji} ${mood.label}` : "📝 Notatka:"}</span>
          {note.text && <span className="line-clamp-1 break-words text-zinc-200">{note.text}</span>}
        </div>
      )}
      {overlaps.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5" data-testid="live-overlaps">
          {overlaps.map((o) => <span key={o.code} className="rounded-md border border-cyan-500/25 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">Razem z {o.firstName} {o.label}</span>)}
        </div>
      )}
    </>
  );
  const open = () => (target.isManual ? setManualDay(target.dateKey) : p.onColleagues(target.dateKey));

  if (active) {
    const total = Math.max(1, (active.endMs - active.startMs) / 1000);
    const elapsed = Math.max(0, (p.now - active.startMs) / 1000);
    const pct = Math.min(100, (elapsed / total) * 100);
    return (
      <>
        <div role="button" tabIndex={0} onClick={open} className="ios-card animate-live-glow space-y-2.5 rounded-3xl border-accent-app/40 p-4" data-testid="live-shift-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[11px] font-extrabold tracking-wider whitespace-nowrap text-ios-green uppercase"><span className="size-2.5 animate-pulse rounded-full bg-ios-green" />{active.isOvertime ? "W trakcie zmiany · nalicza" : "W trakcie zmiany"}</span>
            <div className="flex items-center gap-1.5">{controls}<span className={cn("ml-1 font-bold font-tabular", active.isOvertime ? "text-[11px] text-ios-green" : "text-[12px]")}>{active.isOvertime ? "100%+" : `${pct.toFixed(0)}%`}</span></div>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[16px] font-extrabold font-tabular" data-testid="live-shift-countdown">{active.isOvertime ? `Nalicza dalej · +${fmtCountdown((p.now - active.endMs) / 1000)}` : `Zostało ${fmtCountdown((active.endMs - p.now) / 1000)}`}</p>
              {meta}
            </div>
            {!p.hidePay && p.rate > 0 && (
              <div className="shrink-0 text-right"><p className="text-[10px] font-semibold text-zinc-400 uppercase">Wpadło dziś</p><p className="text-[16px] font-extrabold text-ios-green font-tabular" data-testid="live-earned">+{fmtPLN((elapsed / 3600) * p.rate)}</p></div>
            )}
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full border border-white/[0.06] bg-black/60">
            <div className="h-full rounded-full bg-gradient-to-r from-ios-blue via-[#A855F7] to-ios-green transition-[width] duration-700" style={{ width: `${pct.toFixed(2)}%` }} />
          </div>
          {extras}
        </div>
        {addBtn}{dialogs}
      </>
    );
  }
  const n = next!;
  return (
    <>
      <div role="button" tabIndex={0} onClick={open} className="ios-card space-y-2 rounded-3xl p-4 transition-colors duration-150 hover:bg-ios-card-hover" data-testid="live-shift-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-[11px] font-extrabold tracking-wider whitespace-nowrap text-accent-app uppercase"><span className="size-2 rounded-full bg-accent-app" />Następna zmiana</span>
          {controls}
        </div>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[17px] leading-tight font-extrabold font-tabular" data-testid="live-shift-countdown">Za {fmtCountdown((n.startMs - p.now) / 1000)}</p>
            {meta}
          </div>
          <p className="shrink-0 text-[13px] font-bold text-zinc-200 font-tabular">{p.hideHours ? "•••" : fmtHM(dayParts(n.dateKey).filter((x) => x.endMs > p.now).reduce((a, x) => a + (x.endMs - x.startMs), 0) / 1000)}</p>
        </div>
        {extras}
        {absentToday && (
          <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] pt-2 text-[11px]">
            <span className="truncate font-semibold text-ios-red">🚫 Dziś nieobecny ({absentToday.origStart}–{absentToday.origEnd})</span>
            <button type="button" disabled={busy} onClick={(e) => { e.stopPropagation(); restoreToday(); }} className={cn(chip, "border-ios-red/30 bg-ios-red/15 text-ios-red hover:bg-ios-red/25")} data-testid="live-restore-today-button">Cofnij</button>
          </div>
        )}
      </div>
      {addBtn}{dialogs}
    </>
  );
}

/** "✏️ Godziny": correct today's hours, mark "Nie idę" or go back to the GIR times. */
export function LiveEditDialog({ item, live, onClose }: { item: LiveItem | null; live?: LiveState; onClose: () => void }) {
  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="ios-card sm:max-w-sm" data-testid="live-edit-dialog">
        {item && <LiveEditForm key={item.dateKey} item={item} hasOverride={!!live?.overrides.some((o) => o.date === item.dateKey)} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function LiveEditForm({ item, hasOverride, onClose }: { item: LiveItem; hasOverride: boolean; onClose: () => void }) {
  const online = useOnline();
  const [start, setStart] = useState(item.start);
  const [end, setEnd] = useState(item.end);
  const put = useApiMutation(({ body }: { body: LiveOverrideIn; msg: string }) => send<LiveState>("PUT", `/live/overrides/${item.dateKey}`, body),
    { success: (_d, v) => v.msg, invalidate: [["live"]], onDone: onClose });
  const del = useApiMutation((msg: string) => send<LiveState>("DELETE", `/live/overrides/${item.dateKey}`), { success: (_d, msg) => msg, invalidate: [["live"]], onDone: onClose });
  const busy = put.isPending || del.isPending || !online;
  const save = () => {
    if (start === item.origStart && end === item.origEnd) del.mutate("Zaktualizowano godziny zmiany na żywo ✓");
    else put.mutate({ body: { absent: false, start_time: start, end_time: end }, msg: "Zaktualizowano godziny zmiany na żywo ✓" });
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>Godziny tej zmiany</DialogTitle>
        <DialogDescription data-testid="live-edit-subtitle">{fmtDateShort(item.dateKey)} · W grafiku: {item.origStart} – {item.origEnd}</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5"><Label htmlFor="live-start">Wejście</Label><Input id="live-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} className="h-11 bg-black/40" data-testid="live-edit-start" /></div>
        <div className="space-y-1.5"><Label htmlFor="live-end">Wyjście</Label><Input id="live-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="h-11 bg-black/40" data-testid="live-edit-end" /></div>
      </div>
      <div className="space-y-2">
        <Button className="h-11 w-full rounded-xl" disabled={busy || !start || !end} onClick={save} data-testid="live-edit-save">{put.isPending && <Loader2 className="size-4 animate-spin" />} Zapisz godziny</Button>
        <Button variant="outline" className="w-full border-ios-red/40 text-ios-red" disabled={busy}
          onClick={() => put.mutate({ body: { absent: true, start_time: item.origStart, end_time: item.origEnd }, msg: "Oznaczono nieobecność — zmiana odjęta z podsumowania" })} data-testid="live-edit-absent">🚫 Nie idę na tę zmianę</Button>
        {hasOverride && <Button variant="ghost" className="w-full" disabled={busy} onClick={() => del.mutate("Przywrócono godziny z grafiku Girstaff")} data-testid="live-edit-reset">Przywróć godziny z grafiku</Button>}
      </div>
    </>
  );
}

/** "+ Dodaj do kafelka": a shift GIR doesn't know about yet (e.g. a swap). Shown only on the live card, like the original. */
export function ManualShiftDialog({ day, live, onClose }: { day: string | null; live?: LiveState; onClose: () => void }) {
  return (
    <Dialog open={!!day} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="ios-card sm:max-w-sm" data-testid="manual-shift-dialog">
        {day && <ManualForm key={day} initialDay={day} live={live} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function ManualForm({ initialDay, live, onClose }: { initialDay: string; live?: LiveState; onClose: () => void }) {
  const online = useOnline();
  const existing = live?.manual.find((m) => m.date === initialDay);
  const [day, setDay] = useState(initialDay);
  const [start, setStart] = useState(existing?.start_time ?? "14:00");
  const [end, setEnd] = useState(existing?.end_time ?? "22:00");
  const [label, setLabel] = useState(existing?.label ?? "");
  const put = useApiMutation((b: ManualShiftIn) => send<LiveState>("PUT", `/live/manual/${day}`, b),
    { success: () => `Dodano do kafelka na żywo: ${fmtDateShort(day)} (${start}–${end}) ✓`, invalidate: [["live"]], onDone: onClose });
  const del = useApiMutation(() => send<LiveState>("DELETE", `/live/manual/${initialDay}`), { success: () => "Usunięto zmianę z kafelka", invalidate: [["live"]], onDone: onClose });
  return (
    <>
      <DialogHeader>
        <DialogTitle>Dodaj zmianę do kafelka</DialogTitle>
        <DialogDescription>Zmiana, której jeszcze nie ma w GIR (np. zastępstwo). Licznik na żywo ją uwzględni.</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1.5"><Label htmlFor="manual-date">Data</Label><Input id="manual-date" type="date" value={day} onChange={(e) => setDay(e.target.value)} className="h-11 bg-black/40" data-testid="manual-shift-date" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5"><Label htmlFor="manual-start">Od</Label><Input id="manual-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} className="h-11 bg-black/40" data-testid="manual-shift-start" /></div>
          <div className="space-y-1.5"><Label htmlFor="manual-end">Do</Label><Input id="manual-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="h-11 bg-black/40" data-testid="manual-shift-end" /></div>
        </div>
        <div className="space-y-1.5"><Label htmlFor="manual-label">Opis</Label><Input id="manual-label" value={label} maxLength={24} placeholder="ZASTĘPSTWO" onChange={(e) => setLabel(e.target.value)} className="h-11 bg-black/40" data-testid="manual-shift-label" /></div>
      </div>
      <DialogFooter className="gap-2">
        {existing && <Button variant="outline" className="border-ios-red/40 text-ios-red" disabled={del.isPending || !online} onClick={() => del.mutate(undefined)} data-testid="manual-shift-delete">Usuń</Button>}
        <Button disabled={put.isPending || !online || !day || !start || !end} onClick={() => put.mutate({ start_time: start, end_time: end, label: label.trim() || "ZASTĘPSTWO" })} data-testid="manual-shift-save">
          {put.isPending && <Loader2 className="size-4 animate-spin" />} Zapisz
        </Button>
      </DialogFooter>
    </>
  );
}
