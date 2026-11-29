// Original friends "Porównanie" card: month switcher, people chips and three tabs —
// Wspólne zmiany / Wspólne wolne / Kalendarz ekipy (grid + "Oś czasu dnia").
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fmtDateShort, initials, POLISH_MONTHS } from "@/lib/format";
import { boundsLabel, intervalsOn, overlapMinutes, shortName, type Interval } from "@/lib/metrics";
import type { Friend, GirAttendance, GirShiftDay } from "@/lib/types";
import { cn } from "@/lib/utils";

const BADGE = ["bg-cyan-500 text-black", "bg-amber-400 text-black", "bg-emerald-400 text-black", "bg-pink-400 text-black", "bg-sky-400 text-black", "bg-lime-400 text-black", "bg-orange-400 text-black"];
const BAR = ["bg-cyan-400", "bg-amber-400", "bg-emerald-400", "bg-pink-400", "bg-sky-400", "bg-lime-400", "bg-orange-400"];
type Tab = "shifts" | "free" | "calendar";
const ymd = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const dur = (min: number) => { const h = Math.floor(min / 60), m = Math.round(min % 60); return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`; };
const tabBtn = (on: boolean) => cn("rounded-lg px-2 py-1.5 text-[12px] font-semibold transition-colors duration-150", on ? "border border-[#9B4DFF] bg-accent-app text-white shadow-sm" : "text-zinc-400 hover:text-zinc-200");

export default function FriendsCompare({ today, myName, myAttendance, myShiftDays, friends }: {
  today: string; myName: string; myAttendance: GirAttendance[]; myShiftDays: GirShiftDay[]; friends: Friend[];
}) {
  const all = friends.filter((f) => f.available);
  const [y0, m0] = today.split("-").map(Number);
  const [ym, setYm] = useState({ y: y0!, m: m0! - 1 });
  const [tab, setTab] = useState<Tab>("shifts");
  const [picked, setPicked] = useState<Set<string> | null>(null); // null = "Wszyscy"
  const [selDay, setSelDay] = useState<string | null>(null);
  if (!all.length) return null;

  const selected = picked ? all.filter((f) => picked.has(f.code)) : all;
  const colorIdx = new Map(all.map((f, i) => [f.code, i % BADGE.length]));
  const days = new Date(ym.y, ym.m + 1, 0).getDate();
  const keys = Array.from({ length: days }, (_, i) => ymd(ym.y, ym.m, i + 1));
  const mine = (d: string) => intervalsOn(myAttendance, myShiftDays, d);
  const theirs = (f: Friend, d: string) => intervalsOn(f.attendance, f.shift_days, d);
  const move = (n: number) => { const t = new Date(ym.y, ym.m + n, 1); setYm({ y: t.getFullYear(), m: t.getMonth() }); setSelDay(null); };
  const toggle = (code: string) => {
    const next = new Set(picked ?? all.map((f) => f.code));
    if (picked === null) { next.clear(); all.forEach((f) => f.code !== code && next.add(f.code)); }
    else if (next.has(code)) next.delete(code); else next.add(code);
    setPicked(next.size === 0 ? null : next);
  };

  let summary = "";
  let body: React.ReactNode = null;
  if (!selected.length) body = <p className="py-5 text-center text-[12px] text-zinc-500">Wybierz przynajmniej jedną osobę.</p>;
  else if (tab === "shifts") {
    let total = 0;
    const rows = keys.flatMap((d) => {
      const me = mine(d);
      if (!me.length) return [];
      let best = 0;
      const pills = selected.flatMap((f) => {
        const t = theirs(f, d), ov = overlapMinutes(me, t);
        if (!ov) return [];
        best = Math.max(best, ov);
        return [`${shortName(f.full_name || f.name)} ${boundsLabel(t)}`];
      });
      total += best;
      return pills.length ? [{ d, me: `Ty: ${boundsLabel(me)}`, pills }] : [];
    });
    summary = rows.length ? `Znaleziono ${rows.length} ${rows.length === 1 ? "wspólny dzień" : "wspólnych dni"} (${dur(total)} razem)` : "Brak wspólnych zmian w tym miesiącu";
    body = !rows.length ? <p className="py-5 text-center text-[12px] text-zinc-500">Brak wspólnych zmian w tym miesiącu.</p> : (
      <ul className="space-y-2" data-testid="compare-shifts-list">
        {rows.map((r) => (
          <li key={r.d} className="space-y-2.5 rounded-2xl border border-white/[0.06] bg-black/45 p-3.5" data-testid={`compare-shift-${r.d}`}>
            <div className="flex items-center justify-between gap-2"><span className="text-[14px] font-bold">{fmtDateShort(r.d)}</span><span className="text-[11px] text-zinc-400 font-tabular">{r.me}</span></div>
            <div className="flex flex-wrap gap-1.5">{r.pills.map((p) => <span key={p} className="rounded-lg border border-ios-blue/45 bg-ios-blue/20 px-2.5 py-1 text-[11px] font-semibold text-[#38BDF8] font-tabular">{p}</span>)}</div>
          </li>
        ))}
      </ul>
    );
  } else if (tab === "free") {
    const allFree: string[] = [];
    const partial: { d: string; weekend: boolean; free: string; busy: string }[] = [];
    for (const d of keys) {
      if (d < today || mine(d).length) continue;
      const free: string[] = [], busy: string[] = [];
      selected.forEach((f) => { const t = theirs(f, d); if (t.length) busy.push(`${shortName(f.full_name || f.name)} (${boundsLabel(t)})`); else free.push(shortName(f.full_name || f.name)); });
      const dow = new Date(d + "T12:00:00").getDay();
      if (free.length === selected.length) allFree.push(d);
      else if (free.length) partial.push({ d, weekend: dow === 0 || dow === 6, free: free.join(", "), busy: busy.join(", ") });
    }
    summary = `${allFree.length} ${allFree.length === 1 ? "dzień" : "dni"} dla wszystkich · ${partial.length} częściowo wolnych (od dzisiaj)`;
    body = !allFree.length && !partial.length ? <p className="py-5 text-center text-[12px] text-zinc-500">Brak wspólnych dni wolnych od dzisiaj w tym miesiącu.</p> : (
      <div className="space-y-3" data-testid="compare-free-list">
        {allFree.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-extrabold tracking-wider text-ios-green uppercase">Wszyscy wybrani mają wolne</p>
            <div className="flex flex-wrap gap-2">{allFree.map((d) => <span key={d} className="rounded-xl border border-ios-green/50 bg-ios-green/20 px-3 py-1.5 text-[12px] font-bold text-ios-green">{fmtDateShort(d)}</span>)}</div>
          </div>
        )}
        {partial.length > 0 && (
          <div className="space-y-2 border-t border-white/[0.06] pt-2">
            <p className="text-[11px] font-extrabold tracking-wider text-zinc-400 uppercase">Częściowo wolni (ty + część wybranych)</p>
            {partial.map((p) => (
              <div key={p.d} className="space-y-1.5 rounded-2xl border border-white/[0.06] bg-black/45 p-3.5">
                <div className="flex items-center justify-between gap-2"><span className="text-[14px] font-bold">{fmtDateShort(p.d)}</span>
                  {p.weekend && <span className="rounded-md border border-ios-green/45 bg-ios-green/20 px-2 py-0.5 text-[10px] font-bold text-ios-green">Weekend</span>}</div>
                <p className="text-[12px] leading-relaxed"><span className="font-semibold text-ios-green">Wolne mają {p.free}</span><span className="text-zinc-400">, ale nie mają </span><span className="font-semibold text-ios-red">{p.busy}</span></p>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  } else {
    const prefix = ymd(ym.y, ym.m, 1).slice(0, 7);
    const day = selDay && selDay.startsWith(prefix) ? selDay : today.startsWith(prefix) ? today : ymd(ym.y, ym.m, 1);
    const offset = (new Date(ym.y, ym.m, 1).getDay() + 6) % 7;
    let withShifts = 0;
    const cells = keys.map((d, i) => {
      const iWork = mine(d).length > 0;
      const working = selected.filter((f) => theirs(f, d).length > 0);
      if (iWork || working.length) withShifts++;
      const surface = iWork && working.length ? "border-[#9B4DFF]/70 bg-accent-app/30 hover:bg-accent-app/40" : iWork ? "border-ios-green/65 bg-ios-green/25 hover:bg-ios-green/35"
        : working.length ? "border-white/[0.18] bg-white/[0.11] hover:bg-white/[0.16]" : "border-white/[0.06] bg-black/40 hover:bg-white/[0.05]";
      return (
        <button key={d} type="button" onClick={() => setSelDay(d)} data-testid={`team-cal-day-${d}`}
          className={cn("flex min-h-[52px] flex-col items-center justify-between gap-1 rounded-xl border p-1 transition-colors duration-150 sm:min-h-[60px] sm:p-1.5", surface, d === day && "border-[#A855F7] ring-2 ring-[#A855F7]")}>
          <span className="flex w-full items-center justify-between px-0.5">
            <span className={cn("text-[10px] leading-none font-bold sm:text-[11px]", iWork && !working.length ? "text-ios-green" : iWork || working.length ? "text-white" : "text-zinc-400")}>{i + 1}</span>
            {iWork && <span className="size-1.5 shrink-0 rounded-full bg-ios-green sm:size-2" />}
          </span>
          <span className="flex w-full flex-wrap content-center justify-center gap-[2px] sm:gap-1">
            {working.slice(0, 4).map((f) => <span key={f.code} className={cn("flex size-[14px] items-center justify-center rounded-full text-[7.5px] leading-none font-extrabold shadow-sm sm:size-[18px] sm:text-[9px]", BADGE[colorIdx.get(f.code)!])}>{initials(f.name)}</span>)}
            {working.length > 4 && <span className="flex size-[14px] items-center justify-center rounded-full bg-zinc-700 text-[7.5px] font-bold sm:size-[18px] sm:text-[9px]">+{working.length - 4}</span>}
          </span>
        </button>
      );
    });
    summary = `Kliknij dowolny dzień w siatce, aby otworzyć Oś czasu dnia (${withShifts} ${withShifts === 1 ? "dzień" : "dni"} ze zmianami)`;
    const entries: { key: string; label: string; badge: string; badgeCls: string; bar: string; iv: Interval[] }[] = [];
    const me = mine(day);
    if (me.length) entries.push({ key: "ME", label: `${shortName(myName || "Ty")} (Ty)`, badge: initials(myName || "TY"), badgeCls: "bg-emerald-400 text-black", bar: "bg-emerald-400", iv: me });
    selected.forEach((f) => { const t = theirs(f, day); if (t.length) entries.push({ key: f.code, label: shortName(f.full_name || f.name), badge: initials(f.name), badgeCls: BADGE[colorIdx.get(f.code)!]!, bar: BAR[colorIdx.get(f.code)!]!, iv: t }); });
    const S = 7 * 60, span = 16 * 60;
    body = (
      <div data-testid="team-calendar">
        <div className="mb-2 grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold text-zinc-400">{["Pn", "Wt", "Śr", "Cz", "Pt", "So", "Nd"].map((d) => <div key={d}>{d}</div>)}</div>
        <div className="grid grid-cols-7 gap-1.5">{Array.from({ length: offset }, (_, i) => <div key={`e${i}`} />)}{cells}</div>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-white/[0.06] pt-2.5" data-testid="team-cal-legend">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300"><span className="size-2.5 rounded-full bg-ios-green" />Ty</span>
          {selected.map((f) => <span key={f.code} className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300"><span className={cn("inline-flex size-[18px] items-center justify-center rounded-full text-[9px] font-extrabold", BADGE[colorIdx.get(f.code)!])}>{initials(f.name)}</span>{shortName(f.full_name || f.name)}</span>)}
        </div>
        <div className="mt-3.5 space-y-3 rounded-2xl border border-white/[0.08] bg-black/55 p-3.5" data-testid="team-day-timeline">
          <div className="flex items-center justify-between gap-2">
            <div><p className="text-[10px] font-extrabold tracking-wider text-ios-blue uppercase">Oś czasu dnia</p><p className="mt-0.5 text-[14px] font-extrabold" data-testid="team-day-timeline-date">{fmtDateShort(day)}</p></div>
            <span className="rounded-xl border border-white/[0.08] bg-white/[0.07] px-2.5 py-1 text-[11px] font-bold text-zinc-200 font-tabular" data-testid="team-day-timeline-count">
              {entries.length} {entries.length === 1 ? "osoba" : entries.length >= 2 && entries.length <= 4 ? "osoby" : "osób"} na zmianie
            </span>
          </div>
          {entries.length === 0 ? <p className="py-4 text-center text-[12px] text-zinc-500">Nikt z wybranych osób nie ma wtedy zaplanowanej zmiany (cały dzień wolny).</p> : (
            <>
              <div className="flex justify-between pt-0.5 font-mono text-[10px] text-zinc-500">{["07:00", "11:00", "15:00", "19:00", "23:00"].map((t) => <span key={t}>{t}</span>)}</div>
              <div className="space-y-2.5 pt-1">
                {entries.map((en) => (
                  <div key={en.key} className="space-y-1.5" data-testid={`team-day-row-${en.key}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2"><span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full text-[9px] font-extrabold", en.badgeCls)}>{en.badge}</span><span className="truncate text-[12px] font-bold">{en.label}</span></span>
                      <span className="shrink-0 text-[12px] font-bold text-zinc-200 font-tabular">{boundsLabel(en.iv)}</span>
                    </div>
                    <div className="relative h-4 overflow-hidden rounded-full border border-white/[0.06] bg-white/[0.05]">
                      {en.iv.map((iv) => {
                        const a = Math.max(S, iv.startMin), b = Math.min(S + span, iv.endMin);
                        if (b <= a) return null;
                        return <div key={iv.startMin} className={cn("absolute top-[2px] h-3 rounded-full transition-[left,width] duration-200", en.bar)} style={{ left: `${((a - S) / span) * 100}%`, width: `${Math.max(3, ((b - a) / span) * 100)}%` }} />;
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <section className="ios-card space-y-3 rounded-3xl p-4" data-testid="team-compare">
      <div className="flex items-center justify-between rounded-2xl bg-black/40 px-2 py-1.5">
        <Button variant="ghost" size="icon-sm" aria-label="Poprzedni miesiąc" onClick={() => move(-1)} data-testid="compare-prev-month"><ChevronLeft className="size-4" /></Button>
        <p className="text-[14px] font-bold" data-testid="compare-month-label">{POLISH_MONTHS[ym.m]} {ym.y}</p>
        <Button variant="ghost" size="icon-sm" aria-label="Następny miesiąc" onClick={() => move(1)} data-testid="compare-next-month"><ChevronRight className="size-4" /></Button>
      </div>
      <div className="flex flex-wrap gap-1.5" data-testid="compare-chips">
        <button type="button" onClick={() => setPicked(null)} data-testid="compare-chip-all"
          className={cn("rounded-xl border px-3 py-1.5 text-[12px] transition-colors duration-150", picked === null ? "border-[#9B4DFF] bg-accent-app font-bold text-white" : "border-white/[0.08] bg-black/50 font-semibold text-zinc-300")}>Wszyscy ({all.length})</button>
        {all.map((f) => {
          const on = picked === null || picked.has(f.code);
          return <button key={f.code} type="button" onClick={() => toggle(f.code)} data-testid={`compare-chip-${f.code}`}
            className={cn("rounded-xl border px-3 py-1.5 text-[12px] transition-colors duration-150", on ? "border-[#9B4DFF] bg-accent-app font-bold text-white" : "border-white/[0.08] bg-black/55 font-semibold text-zinc-300")}>{on ? `✓ ${shortName(f.full_name || f.name)}` : shortName(f.full_name || f.name)}</button>;
        })}
      </div>
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/40 p-1" role="tablist">
        {([["shifts", "Wspólne zmiany"], ["free", "Wspólne wolne"], ["calendar", "Kalendarz ekipy"]] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} type="button" onClick={() => setTab(k)} className={tabBtn(tab === k)} data-testid={`compare-tab-${k}`}>{l}</button>
        ))}
      </div>
      {summary && <p className="text-[12px] text-zinc-400" data-testid="compare-summary">{summary}</p>}
      {body}
    </section>
  );
}
