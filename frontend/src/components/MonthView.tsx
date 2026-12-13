import { useEffect, useMemo, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Copy, ImageDown, MapPin, NotebookPen, Sparkles, Star, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, ErrorState, LoadingList } from "@/components/States";
import NoteDialog from "@/components/NoteDialog";
import ScheduleImageDialog from "@/components/ScheduleImageDialog";
import Wrapped from "@/components/Wrapped";
import { LiveCard } from "@/components/LiveShift";
import { useApiMutation } from "@/hooks/useMe";
import { useOnline } from "@/hooks/useOnline";
import { apiGet, send } from "@/lib/api";
import { CHOOSABLE_JOB_COLLEAGUES, CHOOSABLE_JOBS, colleagueAvatarSrc, colleagueName, computeBingoStats, dateKey, FIXED_COLLEAGUE_JOBS, fmtDateShort, fmtHM, fmtPLN, hhmm, initials, POLISH_MONTHS, SHIFT_BINGO_ITEMS, SHIFT_MOODS } from "@/lib/format";
import { computeMetrics, overlapsOn, shortName, type MonthItem, type Person } from "@/lib/metrics";
import type { ColleagueJobIn, ColleagueJobs, Favorites, GirAttendance, GirColleague, GirShiftDay, LiveOverrideIn, LiveState, Settings, ShiftNote } from "@/lib/types";
import { cn } from "@/lib/utils";

type Tab = "all" | "planned" | "worked";

interface Props {
  attendance: GirAttendance[];
  shiftDays: GirShiftDay[];
  rate: number;
  today: string;
  settings?: Settings;
  hidePay?: boolean;
  hideHours?: boolean;
  liveCard?: boolean;
  copyText?: boolean;
  canSeeColleagues?: boolean;
  /** Domyślnie "/gir/colleagues"; dla znajomego np. "/friends/JAGODA-4253/colleagues". */
  colleaguesEndpoint?: string;
  testPrefix?: string;
  /** Own view OR shared friend notes: notes + bingo. */
  notes?: ShiftNote[];
  /** Gdy true, notatki i bingo są tylko do podglądu (widok znajomego). */
  readOnlyNotes?: boolean;
  ownerName?: string;
  selfId?: number | null;
  live?: LiveState;
  overlapPeople?: Person[];
  favorites?: number[];
}

function useNow(enabled: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [enabled]);
  return now;
}

type ListItem = MonthItem & { parts?: MonthItem[] };
function mergeSameDay(list: MonthItem[]): ListItem[] {
  const out: ListItem[] = [];
  for (const it of list) {
    const prev = out[out.length - 1];
    if (prev && prev.dateKey === it.dateKey && prev.type === it.type && it.type !== "worked") {
      const parts = [...(prev.parts ?? [prev]), it].sort((a, b) => a.sortKey.localeCompare(b.sortKey));
      out[out.length - 1] = {
        ...parts[0]!, parts, start: parts[0]!.start, end: parts[parts.length - 1]!.end,
        job: parts.map((x) => x.job).filter(Boolean).join("/"), durationSec: parts.reduce((a, x) => a + x.durationSec, 0),
        pay: parts.reduce((a, x) => a + x.pay, 0), edited: parts.some((x) => x.edited), isManual: parts.some((x) => x.isManual),
      };
    } else out.push(it);
  }
  return out;
}

type Segments = { Colleagues?: GirColleague[] }[];
const colleaguesQuery = (day: string | null, endpoint = "/gir/colleagues") => ({
  queryKey: ["colleagues", endpoint, day],
  queryFn: () => apiGet<Segments>(`${endpoint}?day=${day}`),
  enabled: !!day,
  staleTime: 30 * 60_000,
});
function mergeColleagues(data: Segments | undefined): GirColleague[] {
  const seen = new Map<string, GirColleague>();
  (Array.isArray(data) ? data : []).forEach((seg) => (seg.Colleagues ?? []).forEach((c) => {
    const k = `${c.Id}|${c.ShiftStart ?? ""}|${c.ShiftEnd ?? ""}`;
    if (!seen.has(k)) seen.set(k, c);
  }));
  return [...seen.values()];
}

function Avatar({ c, cls }: { c: GirColleague; cls: string }) {
  const [broken, setBroken] = useState(false);
  const src = colleagueAvatarSrc(c.Image);
  const text = c.Hidden && !c.Alias ? "?" : initials(colleagueName(c));
  return (
    <span className={cn("flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full border text-xs font-bold", cls)}>
      {src && !broken ? <img src={src} alt={colleagueName(c)} loading="lazy" className="size-full object-cover" onError={() => setBroken(true)} data-testid={`colleague-avatar-img-${c.Id}`} /> : text}
    </span>
  );
}

export interface JobTag { job: string; color: string; source: "shared" | "fixed" | "picked" | "mine" }
const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const JOB_FALLBACK: Record<string, string> = { "1 MGR": "#0A84FF", "3 RUN": "#FF9F0A", "7 SER": "#D4C21A", "8 KIT": "#C00000" };

function ColleaguesDialog({ day, endpoint, note, onClose, selfId, favorites, favEnabled, canPickJobs, myShiftDays, people }: {
  day: string | null; endpoint: string; note?: ShiftNote; onClose: () => void; selfId?: number | null; favorites: Set<number>; favEnabled: boolean; canPickJobs: boolean; myShiftDays: GirShiftDay[]; people: Person[];
}) {
  const qc = useQueryClient();
  const q = useQuery(colleaguesQuery(day, endpoint));
  const online = useOnline();
  const picked = useQuery({ queryKey: ["colleague-jobs", day], queryFn: () => apiGet<ColleagueJobs>(`/colleague-jobs?day=${day}`), enabled: !!day && canPickJobs });
  const pick = useApiMutation(({ id, job }: { id: number; job: ColleagueJobIn["job"] }) => send<ColleagueJobs>("PUT", `/colleague-jobs/${day}/${id}`, { job } satisfies ColleagueJobIn),
    { invalidate: [["colleague-jobs", day ?? ""]] });
  const handlePick = (id: number, job: ColleagueJobIn["job"]) => {
    if (!day) return;
    qc.setQueryData<ColleagueJobs>(["colleague-jobs", day], (old) => {
      const jobs = { ...(old?.jobs ?? {}) };
      if (job) jobs[String(id)] = job;
      else delete jobs[String(id)];
      return { ...(old ?? { day, jobs: {} }), day, jobs };
    });
    pick.mutate({ id, job });
  };
  const colors = useMemo(() => {
    const m = new Map<string, string>(Object.entries(JOB_FALLBACK));
    for (const d of [...myShiftDays, ...people.flatMap((x) => x.shift_days)]) for (const sh of d.Shifts ?? []) if (sh.JobAbbr && sh.JobColor) m.set(sh.JobAbbr, sh.JobColor);
    return m;
  }, [myShiftDays, people]);
  const jobsOn = (days: GirShiftDay[], c?: GirColleague) => {
    const shifts = days.filter((d) => dateKey(d.BusinessDate) === day).flatMap((d) => d.Shifts ?? []);
    const exact = c ? shifts.filter((sh) => hhmm(sh.StartDate) === hhmm(c.ShiftStart ?? "")) : [];
    return [...new Set((exact.length ? exact : shifts).map((sh) => sh.JobAbbr || sh.JobDescription || "").filter(Boolean))].join("/");
  };
  const jobFor = (c: GirColleague): JobTag | null => {
    const tag = (job: string, source: JobTag["source"]): JobTag => ({ job, source, color: colors.get(job) ?? colors.get(job.split("/")[0]!) ?? "#3f3f46" });
    if (selfId && c.Id === selfId) { const j = jobsOn(myShiftDays, c); return j ? tag(j, "mine") : null; }
    const name = norm(colleagueName(c));
    const friend = people.find((x) => (x.employee_id != null && x.employee_id === c.Id) || norm(x.full_name || x.name) === name);
    const shared = friend ? jobsOn(friend.shift_days, c) : "";
    if (shared) return tag(shared, "shared");
    if (FIXED_COLLEAGUE_JOBS[c.Id]) return tag(FIXED_COLLEAGUE_JOBS[c.Id]!, "fixed");
    const chosen = picked.data?.jobs[String(c.Id)];
    return chosen ? tag(chosen, "picked") : null;
  };
  const toggle = useApiMutation(({ id, on }: { id: number; on: boolean; name: string }) => send<Favorites>(on ? "PUT" : "DELETE", `/favorites/${id}`),
    { success: (_d, v) => (v.on ? `Dodano do ulubionych: ${v.name} ★` : `Usunięto z ulubionych: ${v.name}`), invalidate: [["favorites"]] });
  const list = useMemo(() => mergeColleagues(q.data).sort((a, b) => {
    const me = (c: GirColleague) => (selfId && c.Id === selfId ? 0 : 1), fav = (c: GirColleague) => (favEnabled && favorites.has(c.Id) ? 0 : 1);
    return me(a) - me(b) || fav(a) - fav(b) || String(a.ShiftStart ?? "").localeCompare(String(b.ShiftStart ?? "")) || colleagueName(a).localeCompare(colleagueName(b), "pl");
  }), [q.data, selfId, favorites, favEnabled]);
  const favCount = favEnabled ? list.filter((c) => c.Id !== selfId && favorites.has(c.Id)).length : 0;

  const noteMood = note ? SHIFT_MOODS.find((m) => m.id === note.mood) : undefined;
  const bingoStats = useMemo(() => (note ? computeBingoStats(note.bingo) : { lines: 0, bestLine: 0, nums: [], winning: new Set<number>() }), [note]);
  const markedSet = useMemo(() => new Set(bingoStats.nums), [bingoStats.nums]);
  const hasAnyMarkedBingo = useMemo(() => (note?.bingo ?? []).some((n) => n !== 25), [note]);

  return (
    <Dialog open={!!day} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="ios-card max-h-[85dvh] w-[calc(100vw-1.5rem)] overflow-x-hidden overflow-y-auto sm:max-w-lg" data-testid="colleagues-dialog">
        <DialogHeader>
          <DialogTitle>Kto pracuje</DialogTitle>
          <DialogDescription>{day ? fmtDateShort(day) : ""}{q.data ? ` • ${list.length} ${list.length === 1 ? "osoba" : "osób"}` : ""}{favCount > 0 ? ` • ★ ${favCount}` : ""}</DialogDescription>
        </DialogHeader>

        {note && (noteMood || note.tags.length > 0 || hasAnyMarkedBingo || note.text) && (
          <div className="min-w-0 space-y-2.5 rounded-2xl border border-white/[0.08] bg-black/40 p-2.5 sm:p-3">
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold tracking-wider text-accent-app uppercase">
              <span className="flex items-center gap-1.5"><Sparkles className="size-3.5" /> Notatka i Shift Bingo</span>
              {bingoStats.lines > 0 ? (
                <span className="text-ios-green">🎉 Bingo ×{bingoStats.lines}</span>
              ) : hasAnyMarkedBingo ? (
                <span className="text-zinc-400">🎯 {bingoStats.nums.filter((n) => n !== 25).length}/48</span>
              ) : null}
            </div>
            {(noteMood || note.tags.length > 0) && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {noteMood && <span className={cn("rounded-full border px-2 py-0.5 font-semibold", noteMood.cls)}>{noteMood.emoji} {noteMood.label}</span>}
                {note.tags.map((t) => <span key={t} className="rounded-full bg-accent-soft px-2 py-0.5 font-medium text-accent-app">{t}</span>)}
              </div>
            )}
            {note.text && (
              <p className="rounded-xl bg-white/[0.04] px-3 py-2 text-sm break-words whitespace-pre-wrap text-zinc-200">{note.text}</p>
            )}
            {hasAnyMarkedBingo && (
              <div className="grid grid-cols-7 gap-0.5 sm:gap-1" role="grid" aria-label="Plansza Shift Bingo (podgląd)">
                {SHIFT_BINGO_ITEMS.map((cell) => {
                  const marked = markedSet.has(cell.num);
                  const win = bingoStats.winning.has(cell.num);
                  return (
                    <div
                      key={cell.num}
                      title={cell.label}
                      className={cn(
                        "flex min-h-[52px] items-center justify-center overflow-hidden rounded-md border p-0.5 text-center text-[7px] leading-[1.08] font-semibold break-words hyphens-auto select-none sm:aspect-square sm:min-h-0 sm:rounded-xl sm:p-1 sm:text-[9px] sm:leading-tight",
                        win
                          ? "border-yellow-400/80 bg-yellow-500/25 text-yellow-100 shadow-[0_0_8px_rgba(250,204,21,0.2)]"
                          : marked
                            ? "border-accent-app/80 bg-accent-app/25 text-white"
                            : "border-white/[0.06] bg-white/[0.02] text-zinc-500",
                      )}
                    >
                      <span>{cell.isFree ? "FREE" : cell.label}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} testId="colleagues-error" />
          : q.isPending ? <LoadingList rows={3} testId="colleagues-loading" />
          : list.length === 0 ? <EmptyState title="Brak danych o ekipie na ten dzień" testId="colleagues-empty" />
          : (
            <ul className="max-h-[45vh] space-y-2 overflow-y-auto" data-testid="colleagues-list">
              {list.map((c) => {
                const isMe = !!selfId && c.Id === selfId, isFav = favEnabled && !isMe && favorites.has(c.Id), name = colleagueName(c);
                const hiddenNoAlias = !!c.Hidden && !c.Alias;
                return (
                  <li key={`${c.Id}-${c.ShiftStart}`} className={cn("flex items-center justify-between gap-2 rounded-2xl border px-3 py-2.5", isMe ? "border-ios-blue/30 bg-ios-blue/10" : isFav ? "border-ios-orange/35 bg-ios-orange/10" : "border-white/[0.06] bg-black/40")} data-testid={`colleague-${c.Id}`}>
                    <span className="flex min-w-0 flex-1 items-center gap-2.5">
                      <Avatar c={c} cls={isMe ? "border-ios-blue/60 bg-ios-blue text-white" : isFav ? "border-ios-orange/45 bg-ios-orange/20 text-ios-orange" : hiddenNoAlias ? "border-ios-orange/30 bg-ios-orange/20 text-ios-orange" : "border-white/[0.08] bg-ios-card-hover text-zinc-200"} />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className={cn("break-words text-sm leading-snug font-semibold", hiddenNoAlias && "text-ios-orange")}>{name}</span>
                          {isMe && <span className="rounded bg-ios-blue/25 px-1.5 py-0.5 text-[10px] font-bold text-ios-blue">TY</span>}
                          {isFav && <span className="rounded border border-ios-orange/30 bg-ios-orange/20 px-1.5 py-0.5 text-[10px] font-extrabold text-ios-orange">ULUBIONY</span>}
                          {c.Hidden && <span className="rounded border border-yellow-400/40 bg-yellow-400/15 px-1.5 py-0.5 text-[10px] font-extrabold text-yellow-300" data-testid={`colleague-hidden-${c.Id}`}>Ukryty</span>}
                        </span>
                        <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500 font-tabular">
                          {(() => {
                            const j = jobFor(c);
                            return j && (j.source !== "picked") ? (
                              <span className="rounded px-1.5 py-0.5 text-[10px] font-bold text-white uppercase" style={{ backgroundColor: j.color }} title={j.source === "shared" ? "Z udostępnionego grafiku" : undefined} data-testid={`colleague-job-${c.Id}`}>{j.job}</span>
                            ) : null;
                          })()}
                          ID: {c.Id}
                        </span>
                        {canPickJobs && CHOOSABLE_JOB_COLLEAGUES.has(c.Id) && jobFor(c)?.source !== "shared" && (
                          <span className="mt-1 flex gap-1" role="radiogroup" aria-label="Stanowisko" data-testid={`colleague-job-toggle-${c.Id}`}>
                            {CHOOSABLE_JOBS.map((job) => {
                              const on = picked.data?.jobs[String(c.Id)] === job;
                              return (
                                <button key={job} type="button" role="radio" aria-checked={on} disabled={!online}
                                  onClick={() => handlePick(c.Id, on ? null : job)} data-testid={`colleague-job-option-${c.Id}-${job.replace(" ", "-")}`}
                                  className={cn("rounded px-1.5 py-0.5 text-[10px] font-bold uppercase transition-[background-color,color,transform] duration-100 active:scale-95", on ? "text-white" : "bg-white/[0.06] text-zinc-500 hover:text-zinc-200")}
                                  style={on ? { backgroundColor: colors.get(job) ?? "#3f3f46" } : undefined}>{job}</button>
                              );
                            })}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <span className="text-right font-mono text-xs text-zinc-300 font-tabular">{hhmm(c.ShiftStart ?? "")}–{hhmm(c.ShiftEnd ?? "")}</span>
                      {favEnabled && !isMe && (
                        <button type="button" aria-label={isFav ? "Usuń z ulubionych" : "Dodaj do ulubionych"} disabled={!online || toggle.isPending}
                          onClick={() => toggle.mutate({ id: c.Id, on: !isFav, name })} data-testid={`colleague-fav-${c.Id}`}
                          className={cn("flex size-8 items-center justify-center rounded-xl border transition-transform duration-150 active:scale-90", isFav ? "border-ios-orange/40 bg-ios-orange/20 text-ios-orange" : "border-white/[0.08] bg-white/[0.04] text-zinc-500 hover:text-zinc-200")}>
                          <Star className="size-4" fill={isFav ? "currentColor" : "none"} />
                        </button>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
      </DialogContent>
    </Dialog>
  );
}

function NoteBadge({ note, testId }: { note: ShiftNote; testId: string }) {
  const mood = SHIFT_MOODS.find((m) => m.id === note.mood);
  const bingo = computeBingoStats(note.bingo);
  const markedCount = note.bingo.filter((n) => n !== 25).length;
  return (
    <p className="mt-1 flex flex-wrap items-center gap-1 text-[10px]" data-testid={testId}>
      {mood && <span className={cn("rounded-full border px-1.5 py-0.5 font-semibold", mood.cls)}>{mood.emoji} {mood.label}</span>}
      {note.tags.slice(0, 3).map((t) => <span key={t} className="text-accent-app">{t}</span>)}
      {bingo.lines > 0 ? <span className="text-ios-green">🎉 Bingo ×{bingo.lines}</span> : markedCount > 0 ? <span className="text-zinc-400">🎯 Bingo {markedCount}/48</span> : null}
      {note.text && <span className="break-words text-zinc-400">„{note.text}”</span>}
    </p>
  );
}

export default function MonthView(p: Props) {
  const pfx = p.testPrefix ?? "hours";
  const endpoint = p.colleaguesEndpoint ?? "/gir/colleagues";
  const [ty, tm] = p.today.split("-").map(Number);
  const [year, setYear] = useState(ty!);
  const [month, setMonth] = useState(tm! - 1);
  const [tab, setTab] = useState<Tab>("all");
  const [day, setDay] = useState<string | null>(null);
  const [noteDay, setNoteDay] = useState<string | null>(null);
  const [imageOpen, setImageOpen] = useState(false);
  const noteMap = useMemo(() => new Map((p.notes ?? []).map((n) => [n.date, n])), [p.notes]);
  const own = !!p.notes && !p.readOnlyNotes;
  const now = useNow(!!p.liveCard);
  const online = useOnline();
  const overrides = useMemo(() => (own && p.live ? new Map(p.live.overrides.map((o) => [o.date, o])) : undefined), [own, p.live]);
  const overlapsFor = (d: string) => (p.overlapPeople?.length ? overlapsOn(p.attendance, p.shiftDays, p.overlapPeople, d) : []);
  const setOv = useApiMutation(({ day, body }: { day: string; body: LiveOverrideIn; msg: string }) => send<LiveState>("PUT", `/live/overrides/${day}`, body),
    { success: (_d, v) => v.msg, invalidate: [["live"]] });
  const delOv = useApiMutation(({ day }: { day: string; msg: string }) => send<LiveState>("DELETE", `/live/overrides/${day}`), { success: (_d, v) => v.msg, invalidate: [["live"]] });
  const delManual = useApiMutation((day: string) => send<LiveState>("DELETE", `/live/manual/${day}`), { success: () => "Usunięto dodaną zmianę", invalidate: [["live"]] });
  const m = useMemo(
    () => computeMetrics(year, month, p.attendance, p.shiftDays, p.hidePay ? 0 : p.rate, {
      settings: p.settings,
      nowMs: now,
      overrides,
      manualShifts: own ? p.live?.manual : undefined,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [year, month, p.attendance, p.shiftDays, p.rate, p.hidePay, p.settings, overrides, own ? p.live?.manual : undefined, Math.floor(now / 60000)],
  );
  const shift = (d: number) => {
    const t = new Date(year, month + d, 1);
    setYear(t.getFullYear());
    setMonth(t.getMonth());
  };
  const upcomingList = mergeSameDay([...m.planned, ...m.removed].sort((a, b) => a.sortKey.localeCompare(b.sortKey)));
  const pastList = mergeSameDay([...m.worked, ...m.missed].sort((a, b) => b.sortKey.localeCompare(a.sortKey)));
  const items = tab === "planned" ? upcomingList : tab === "worked" ? pastList : [...upcomingList, ...pastList];
  const favSet = useMemo(() => new Set(p.favorites ?? []), [p.favorites]);
  const favDays = own && favSet.size ? [...new Set(items.filter((i) => i.type === "worked" || i.type === "planned").map((i) => i.dateKey))] : [];
  const favQueries = useQueries({ queries: favDays.map((d) => colleaguesQuery(d, endpoint)) });
  const favsOn = (d: string) => {
    const idx = favDays.indexOf(d);
    if (idx < 0) return [];
    const seen = new Set<number>();
    return mergeColleagues(favQueries[idx]?.data).filter((c) => c.Id !== p.selfId && favSet.has(c.Id) && !seen.has(c.Id) && !!seen.add(c.Id))
      .map((c) => ({ id: c.Id, label: `${shortName(colleagueName(c))} ${hhmm(c.ShiftStart ?? "")}–${hhmm(c.ShiftEnd ?? "")}` }));
  };
  const pay = (v: number) => (p.hidePay ? "•••" : fmtPLN(v));
  const hrs = (s: number) => (p.hideHours ? "•••" : fmtHM(s));

  const copyText = () => {
    const lines = m.planned.map((i) => `${fmtDateShort(i.dateKey)}: ${i.start}–${i.end} (${i.job})`);
    void navigator.clipboard?.writeText(`Grafik ${POLISH_MONTHS[month]} ${year}\n${lines.join("\n") || "brak zaplanowanych zmian"}`);
    toast.success("Skopiowano grafik jako tekst");
  };

  return (
    <div>
      {p.liveCard && (
        <LiveCard shiftDays={p.shiftDays} attendance={p.attendance} live={p.live} own={own} today={p.today} now={now} rate={p.hidePay ? 0 : p.rate}
          hidePay={p.hidePay} hideHours={p.hideHours} notes={noteMap} notesEnabled={own} overlapsFor={overlapsFor}
          onNote={setNoteDay} onColleagues={(d) => p.canSeeColleagues && setDay(d)} />
      )}
      <div className="mb-4 flex items-center justify-between">
        <Button variant="ghost" size="icon" onClick={() => shift(-1)} aria-label="Poprzedni miesiąc" data-testid={`${pfx}-prev-month`}><ChevronLeft className="size-5" /></Button>
        <p className="text-lg font-bold" data-testid={`${pfx}-month-label`}>{POLISH_MONTHS[month]} {year}</p>
        <Button variant="ghost" size="icon" onClick={() => shift(1)} aria-label="Następny miesiąc" data-testid={`${pfx}-next-month`}><ChevronRight className="size-5" /></Button>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3">
        <div className="ios-card rounded-3xl p-4" data-testid={`${pfx}-worked-card`}>
          <p className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">Przepracowane</p>
          <p className="mt-1 font-mono text-2xl font-bold text-ios-green font-tabular" data-testid={`${pfx}-worked-hours`}>{hrs(m.workedSeconds)}</p>
          <p className="text-xs text-zinc-400" data-testid={`${pfx}-worked-pay`}>{pay(m.earnedPay)}</p>
        </div>
        <div className="ios-card rounded-3xl p-4" data-testid={`${pfx}-planned-card`}>
          <p className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">Zaplanowane</p>
          <p className="mt-1 font-mono text-2xl font-bold text-accent-app font-tabular" data-testid={`${pfx}-planned-hours`}>{hrs(m.plannedSeconds)}</p>
          <p className="text-xs text-zinc-400">{pay(m.plannedPay)}</p>
          {m.manualPlannedSeconds > 0 && (
            <p className="mt-1 text-[10px] font-bold text-ios-green font-tabular" data-testid={`${pfx}-planned-manual-plus`}>
              +{hrs(m.manualPlannedSeconds)}{!p.hidePay && m.manualPlannedPay > 0 ? ` (+${pay(m.manualPlannedPay)})` : ""} dodanych
            </p>
          )}
        </div>
        <div className="ios-card col-span-2 flex items-center justify-between rounded-3xl p-4" data-testid={`${pfx}-total-card`}>
          <div>
            <p className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">Razem w miesiącu</p>
            <p className="font-mono text-sm text-zinc-300 font-tabular">{hrs(m.workedSeconds + m.plannedSeconds)}</p>
            {m.manualPlannedSeconds > 0 && (
              <p className="mt-0.5 text-[11px] font-semibold text-ios-green font-tabular" data-testid={`${pfx}-total-manual-plus`}>
                w tym +{hrs(m.manualPlannedSeconds)} z dodanych zmian{!p.hidePay && m.manualPlannedPay > 0 ? ` (+${pay(m.manualPlannedPay)})` : ""}
              </p>
            )}
            {!p.hidePay && m.extraPay !== 0 && (
              <p className="mt-1 text-[11px] text-zinc-500">
                {m.bonusZl > 0 && `premia +${fmtPLN(m.bonusZl)} `}{m.groszkiZl > 0 && `groszki +${fmtPLN(m.groszkiZl)} `}{m.medicoverDeduction > 0 && `Medicover −${fmtPLN(m.medicoverDeduction)}`}
              </p>
            )}
          </div>
          <p className="font-mono text-2xl font-bold font-tabular" data-testid={`${pfx}-total-pay`}>{pay(m.totalPay)}</p>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex rounded-full bg-ios-card p-1" role="tablist">
          {(["all", "planned", "worked"] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} data-testid={`${pfx}-tab-${t}`}
              className={cn("rounded-full px-3 py-1.5 text-xs font-semibold transition-colors duration-150", tab === t ? "bg-accent-app text-white" : "text-zinc-400 hover:text-white")}>
              {t === "all" ? "Wszystkie" : t === "planned" ? "Zaplanowane" : "Przepracowane"}
            </button>
          ))}
        </div>
        <div className="flex">
          {own && <Button variant="ghost" size="sm" onClick={() => setImageOpen(true)} data-testid={`${pfx}-image-export`}><ImageDown className="size-3.5" /><span className="hidden sm:inline">Obrazek</span></Button>}
          {p.copyText && <Button variant="ghost" size="sm" onClick={copyText} data-testid={`${pfx}-copy-text`}><Copy className="size-3.5" /><span className="hidden sm:inline">Kopiuj tekst</span></Button>}
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState title="Brak zmian w tym miesiącu" text="Grafik i godziny pojawią się po odświeżeniu danych z GIR Staff." testId={`${pfx}-empty`} />
      ) : (
        <ul className="space-y-2" data-testid={`${pfx}-list`}>
          {items.map((i) => i.type === "removed" ? (
            <li key={i.key} className="flex items-center justify-between gap-2.5 rounded-2xl border border-ios-red/25 bg-ios-red/[0.06] p-3.5" data-testid={`${pfx}-item-removed`}>
              <div className="min-w-0">
                <p className="flex items-center gap-2"><span className="size-2 shrink-0 rounded-full bg-ios-red" /><span className="text-sm font-semibold text-zinc-300 line-through">{fmtDateShort(i.dateKey)}</span>
                  <span className="text-xs text-zinc-500 line-through font-tabular">{i.parts ? i.parts.map((x) => `${x.origStart ?? x.start} – ${x.origEnd ?? x.end}`).join(" / ") : `${i.origStart} – ${i.origEnd}`}</span></p>
                <p className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-4">
                  <span className="rounded-md border border-ios-red/25 bg-ios-red/15 px-2 py-0.5 text-[10px] font-bold text-ios-red">Nieobecność / usunięta</span>
                  <span className="text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">{i.job}</span>
                </p>
              </div>
              <button type="button" disabled={!online || delOv.isPending} onClick={() => delOv.mutate({ day: i.dateKey, msg: `Przywrócono zmianę z dnia ${fmtDateShort(i.dateKey)} ✓` })} data-testid={`${pfx}-restore-${i.dateKey}`}
                className="shrink-0 rounded-xl border border-ios-green/35 bg-ios-green/15 px-3 py-1.5 text-[12px] font-bold text-ios-green transition-transform duration-150 hover:bg-ios-green/25 active:scale-95">Przywróć</button>
            </li>
          ) : (
            <li key={i.key} className="flex items-stretch gap-2" data-testid={`${pfx}-item-${i.type}`}>
              <button type="button" disabled={!p.canSeeColleagues && !i.isManual} onClick={() => setDay(i.dateKey)}
                className={cn("ios-card flex min-w-0 flex-1 items-center gap-3 rounded-2xl p-3.5 text-left transition-colors duration-150", (p.canSeeColleagues || i.isManual) && "hover:bg-ios-card-hover", i.isManual && "border-ios-green/30 bg-ios-green/[0.04]", i.type === "missed" && "opacity-50")}>
                <span className="flex h-10 w-1 shrink-0 flex-col overflow-hidden rounded-full">
                  {(i.parts ?? [i]).map((x) => <span key={x.key} className="flex-1" style={{ backgroundColor: i.type === "worked" || x.isManual ? "#30D158" : x.jobColor }} />)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-zinc-400">{fmtDateShort(i.dateKey)}{i.job && ` · ${i.job}`}{i.type === "missed" && " · minęła"}
                    {i.isManual && <span className="ml-1.5 rounded border border-ios-green/35 bg-ios-green/20 px-1.5 py-0.5 text-[10px] font-extrabold text-ios-green" data-testid={`${pfx}-item-manual-badge-${i.dateKey}`}>+ DODANA</span>}
                    {i.edited && <span className="ml-1.5 rounded border border-ios-orange/30 bg-ios-orange/20 px-1.5 py-0.5 text-[10px] font-bold text-ios-orange">skorygowano</span>}</p>
                  <p className={cn("font-mono font-bold font-tabular", i.parts ? "text-base" : "text-lg")} data-testid={`${pfx}-item-time-${i.dateKey}`}>{i.parts ? i.parts.map((x) => `${x.start}–${x.end}`).join("/") : `${i.start}–${i.end}`}</p>
                  {i.unit && <p className="flex items-center gap-1 truncate text-[11px] text-zinc-500"><MapPin className="size-3" />{i.unit}</p>}
                  {i.type !== "missed" && (overlapsFor(i.dateKey).length > 0 || favsOn(i.dateKey).length > 0) && (
                    <p className="mt-1 flex flex-wrap gap-1" data-testid={`${pfx}-overlaps-${i.dateKey}`}>
                      {favsOn(i.dateKey).map((f) => <span key={`fav-${f.id}`} className="rounded-md border border-ios-orange/30 bg-ios-orange/15 px-2 py-0.5 text-[10px] font-bold text-ios-orange" data-testid={`${pfx}-fav-chip-${i.dateKey}-${f.id}`}>★ {f.label}</span>)}
                      {overlapsFor(i.dateKey).map((o) => <span key={o.code} className="rounded-md border border-cyan-500/25 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">Razem z {o.firstName} {o.label}</span>)}
                    </p>
                  )}
                  {noteMap.get(i.dateKey) && <NoteBadge note={noteMap.get(i.dateKey)!} testId={`${pfx}-note-badge-${i.dateKey}`} />}
                </div>
                <div className="text-right">
                  <p className={cn("font-mono text-sm font-semibold font-tabular", i.type === "worked" || i.isManual ? "text-ios-green" : "text-zinc-200")}>{i.isManual ? `+${hrs(i.durationSec)}` : hrs(i.durationSec)}</p>
                  {i.breakSec > 0 && <p className="text-[10px] text-zinc-500">przerwa {Math.round(i.breakSec / 60)} min</p>}
                  {i.type !== "missed" && <p className={cn("text-[11px]", i.isManual ? "font-semibold text-ios-green/90" : "text-zinc-500")}>{i.isManual && !p.hidePay ? `+${pay(i.pay)}` : pay(i.pay)}</p>}
                </div>
                {p.canSeeColleagues && <Users className="size-4 shrink-0 text-zinc-600" />}
              </button>
              {own && i.type === "planned" && (
                <button type="button" aria-label={i.isManual ? `Usuń dodaną zmianę ${i.dateKey}` : `Usuń zmianę ${i.dateKey} (nieobecność)`} title={i.isManual ? "Usuń dodaną zmianę" : "Usuń zmianę (nieobecność)"} disabled={!online || setOv.isPending || delManual.isPending}
                  onClick={() => (i.isManual ? delManual.mutate(i.dateKey) : setOv.mutate({ day: i.dateKey, body: { absent: true, start_time: i.origStart ?? i.start, end_time: i.origEnd ?? i.end }, msg: `Usunięto zmianę z dnia ${fmtDateShort(i.dateKey)}` }))}
                  data-testid={`${pfx}-remove-${i.dateKey}`}
                  className="flex w-11 shrink-0 items-center justify-center rounded-2xl border border-ios-red/30 bg-ios-red/10 text-ios-red transition-colors duration-150 hover:bg-ios-red/25">
                  <Trash2 className="size-4" />
                </button>
              )}
              {own && (i.type === "worked" || i.type === "planned") && (
                <button type="button" aria-label={`Notatka ${i.dateKey}`} onClick={() => setNoteDay(i.dateKey)} data-testid={`${pfx}-note-button-${i.dateKey}`}
                  className={cn("ios-card flex w-11 shrink-0 items-center justify-center rounded-2xl transition-colors duration-150 hover:text-accent-app", noteMap.get(i.dateKey) ? "text-amber-300" : "text-zinc-400")}>
                  {noteMap.get(i.dateKey)?.mood ? <span className="text-lg">{SHIFT_MOODS.find((m) => m.id === noteMap.get(i.dateKey)!.mood)?.emoji}</span> : <NotebookPen className="size-4" />}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {p.canSeeColleagues && <ColleaguesDialog day={day} endpoint={endpoint} note={day ? noteMap.get(day) : undefined} onClose={() => setDay(null)} selfId={p.selfId} favorites={favSet} favEnabled={own && p.favorites !== undefined} canPickJobs={own} myShiftDays={p.shiftDays} people={p.overlapPeople ?? []} />}
      {own && (
        <>
          <Wrapped year={year} month={month} metrics={m} selfId={p.selfId ?? null} notes={p.notes ?? []} />
          <NoteDialog day={noteDay} note={noteDay ? noteMap.get(noteDay) : undefined} onClose={() => setNoteDay(null)} />
          <ScheduleImageDialog open={imageOpen} onOpenChange={setImageOpen} attendance={p.attendance} shiftDays={p.shiftDays}
            ownerName={p.ownerName ?? ""} year={year} month={month} today={p.today} />
        </>
      )}
    </div>
  );
}
