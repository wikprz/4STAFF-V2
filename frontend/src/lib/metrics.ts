// Port of computeMetrics() from the original hours.js with manualShifts ("DODATKOWA ZMIANA") support.
import { dateKey, hhmm, MEDICOVER_PACKAGES } from "./format";
import type { GirAttendance, GirShiftDay, LiveOverride, ManualShift, Settings } from "./types";

export interface MonthItem {
  type: "worked" | "planned" | "missed" | "removed";
  key: string;
  dateKey: string;
  sortKey: string;
  start: string;
  end: string;
  startIso?: string;
  endIso?: string;
  durationSec: number;
  breakSec: number;
  unit: string;
  job: string;
  jobColor: string;
  pay: number;
  /** Own view: hours corrected on the live card; original GIR times kept for "Przywróć". */
  edited?: boolean;
  origStart?: string;
  origEnd?: string;
  /** Hand-added shift ("DODATKOWA ZMIANA") shown with a clear badge and plus in hours/pay. */
  isManual?: boolean;
}

export interface Metrics {
  workedSeconds: number;
  plannedSeconds: number;
  manualPlannedSeconds: number;
  earnedPay: number;
  plannedPay: number;
  manualPlannedPay: number;
  bonusZl: number;
  groszkiZl: number;
  groszki: number;
  medicoverDeduction: number;
  extraPay: number;
  totalPay: number;
  worked: MonthItem[];
  planned: MonthItem[];
  missed: MonthItem[];
  removed: MonthItem[];
  upcoming: MonthItem[];
}

export function computeMetrics(
  year: number,
  month: number,
  attendance: GirAttendance[],
  shiftDays: GirShiftDay[],
  rate: number,
  opts: {
    settings?: Settings;
    nowMs: number;
    overrides?: Map<string, LiveOverride>;
    manualShifts?: ManualShift[];
  },
): Metrics {
  const inMonth = (k: string) => {
    const d = new Date(k + "T12:00:00");
    return d.getFullYear() === year && d.getMonth() === month;
  };
  const workedDates = new Set<string>();
  let workedSeconds = 0;
  const worked: MonthItem[] = [];
  for (const rec of attendance) {
    const k = dateKey(rec.BusinessDate || rec.EntryDate);
    if (!k) continue;
    workedDates.add(k);
    if (!inMonth(k)) continue;
    const net = Number(rec.NetComputableTime) || 0;
    const brk = (rec.Breaks ?? []).reduce((a, b) => a + (Number(b.TotalTime) || 0), 0);
    workedSeconds += net;
    worked.push({
      type: "worked",
      key: `w-${rec.EntryDate}`,
      dateKey: k,
      sortKey: rec.EntryDate || `${k}T00:00:00`,
      start: hhmm(rec.EntryDate),
      end: hhmm(rec.ExitDate),
      durationSec: net,
      breakSec: brk,
      unit: rec.UnitName || "",
      job: "",
      jobColor: "#30D158",
      pay: (net / 3600) * rate,
    });
  }

  let plannedSeconds = 0;
  let manualPlannedSeconds = 0;
  let manualPlannedPay = 0;
  const planned: MonthItem[] = [];
  const missed: MonthItem[] = [];
  const upcoming: MonthItem[] = [];
  const removed: MonthItem[] = [];
  const scheduledDates = new Set<string>();

  for (const day of shiftDays) {
    const k = dateKey(day.BusinessDate);
    if (!k || !Array.isArray(day.Shifts) || !day.Shifts.length) continue;
    scheduledDates.add(k);
    if (workedDates.has(k)) continue;
    const ov = opts.overrides?.get(k);
    for (const s of day.Shifts) {
      let startMs = new Date(s.StartDate).getTime();
      let endMs = new Date(s.EndDate).getTime();
      let start = hhmm(s.StartDate);
      let end = hhmm(s.EndDate);
      const edited = !!ov && !ov.absent;
      if (edited) {
        const ts = shiftTimestamps(k, ov.start_time, ov.end_time);
        if (ts) [startMs, endMs, start, end] = [ts.startMs, ts.endMs, ov.start_time, ov.end_time];
      }
      const dur = !isNaN(startMs) && !isNaN(endMs) && endMs > startMs ? (endMs - startMs) / 1000 : 0;
      const absent = !!ov?.absent;
      const isMissed = !absent && !isNaN(endMs) && endMs < opts.nowMs;
      const item: MonthItem = {
        type: absent ? "removed" : isMissed ? "missed" : "planned",
        key: `s-${s.Id}-${s.StartDate}`,
        dateKey: k,
        sortKey: s.StartDate || `${k}T00:00:00`,
        start,
        end,
        startIso: edited ? new Date(startMs).toISOString() : s.StartDate,
        endIso: edited ? new Date(endMs).toISOString() : s.EndDate,
        durationSec: dur,
        breakSec: 0,
        unit: s.UnitDescription || "",
        job: s.JobAbbr || s.JobDescription || "ZMIANA",
        jobColor: s.JobColor || "#0A84FF",
        pay: isMissed || absent ? 0 : (dur / 3600) * rate,
        edited,
        origStart: hhmm(s.StartDate),
        origEnd: hhmm(s.EndDate),
      };
      if (absent) {
        if (inMonth(k)) removed.push(item);
      } else if (isMissed) {
        if (inMonth(k)) missed.push(item);
      } else {
        upcoming.push(item);
        if (inMonth(k)) {
          plannedSeconds += dur;
          planned.push(item);
        }
      }
    }
  }

  // Hand-added shifts ("DODATKOWA ZMIANA"): hidden automatically once GIR has attendance or an official shift on that day.
  for (const mShift of opts.manualShifts ?? []) {
    const k = mShift.date;
    if (!k || workedDates.has(k) || scheduledDates.has(k)) continue;
    const ts = shiftTimestamps(k, mShift.start_time, mShift.end_time);
    if (!ts || ts.endMs <= ts.startMs) continue;
    const dur = (ts.endMs - ts.startMs) / 1000;
    const isMissed = ts.endMs < opts.nowMs;
    const itemPay = isMissed ? 0 : (dur / 3600) * rate;
    const item: MonthItem = {
      type: isMissed ? "missed" : "planned",
      key: `manual-${k}`,
      dateKey: k,
      sortKey: `${k}T${mShift.start_time}:00`,
      start: mShift.start_time,
      end: mShift.end_time,
      startIso: new Date(ts.startMs).toISOString(),
      endIso: new Date(ts.endMs).toISOString(),
      durationSec: dur,
      breakSec: 0,
      unit: "Dodana ręcznie",
      job: `DODANA · ${mShift.label || "ZASTĘPSTWO"}`,
      jobColor: "#30D158",
      pay: itemPay,
      isManual: true,
    };
    if (isMissed) {
      if (inMonth(k)) missed.push(item);
    } else {
      upcoming.push(item);
      if (inMonth(k)) {
        plannedSeconds += dur;
        manualPlannedSeconds += dur;
        manualPlannedPay += itemPay;
        planned.push(item);
      }
    }
  }

  const st = opts.settings;
  const features = st?.features ?? {};
  const monthKey = `${year}-${String(month + 1).padStart(2, "0")}`;
  const bonus = st && features.bonusesAndGroszki ? st.bonuses[monthKey] ?? {} : {};
  const bonusZl = Math.max(0, Number(bonus.bonusZl) || 0);
  const groszki = Math.max(0, Math.floor(Number(bonus.groszki) || 0));
  const groszkiZl = groszki * 10;
  const medicoverOn = !!st && features.medicoverOption !== false && st.medicover_active;
  const medicoverDeduction = medicoverOn ? MEDICOVER_PACKAGES[st!.medicover_pkg].price : 0;
  const extraPay = bonusZl + groszkiZl - medicoverDeduction;
  const workedH = workedSeconds / 3600;
  const plannedH = plannedSeconds / 3600;
  const desc = (a: MonthItem, b: MonthItem) => b.sortKey.localeCompare(a.sortKey);
  const asc = (a: MonthItem, b: MonthItem) => a.sortKey.localeCompare(b.sortKey);
  return {
    workedSeconds,
    plannedSeconds,
    manualPlannedSeconds,
    earnedPay: workedH * rate,
    plannedPay: plannedH * rate,
    manualPlannedPay,
    bonusZl,
    groszkiZl,
    groszki,
    medicoverDeduction,
    extraPay,
    totalPay: Math.max(0, (workedH + plannedH) * rate + extraPay),
    worked: worked.sort(desc),
    planned: planned.sort(asc),
    missed: missed.sort(desc),
    removed: removed.sort(asc),
    upcoming: upcoming.sort(asc),
  };
}

export interface DayShift { start: string; end: string; job: string; color: string }
/** Shifts of one business day from a GIR schedule, sorted by start. */
export function shiftsOn(days: GirShiftDay[], day: string): DayShift[] {
  return days.filter((d) => d.BusinessDate.slice(0, 10) === day).flatMap((d) => d.Shifts ?? [])
    .map((s) => ({ start: s.StartDate, end: s.EndDate, job: s.JobAbbr || s.JobDescription || "", color: s.JobColor || "" }))
    .sort((a, b) => a.start.localeCompare(b.start));
}

/** HH:MM on a business day → timestamps; an end not after the start rolls over midnight (original buildShiftTimestampsFromHHMM). */
export function shiftTimestamps(day: string, start: string, end: string): { startMs: number; endMs: number } | null {
  const toMin = (t: string) => (/^\d{2}:\d{2}$/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null);
  const a = toMin(start), b = toMin(end);
  const base = new Date(`${day}T00:00:00`).getTime();
  if (a === null || b === null || isNaN(base)) return null;
  return { startMs: base + a * 60000, endMs: base + (b <= a ? b + 1440 : b) * 60000 };
}

// ---- "Razem z …": overlaps with friends (original getScheduleIntervalsForDate / computeIntervalsOverlap) ----
export interface Interval { startMin: number; endMin: number }
const hm = (iso: string) => {
  const t = hhmm(iso);
  return /^\d{2}:\d{2}$/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null;
};
function pushInterval(out: Interval[], a: string, b: string) {
  const s = hm(a), e = hm(b);
  if (s !== null && e !== null) out.push({ startMin: s, endMin: e <= s ? e + 1440 : e });
}
/** Worked attendance wins; otherwise the planned shifts of that day. */
export function intervalsOn(attendance: GirAttendance[], shiftDays: GirShiftDay[], day: string): Interval[] {
  const out: Interval[] = [];
  for (const r of attendance) if (dateKey(r.BusinessDate || r.EntryDate) === day) pushInterval(out, r.EntryDate, r.ExitDate);
  if (out.length) return out;
  for (const d of shiftDays) if (dateKey(d.BusinessDate) === day) for (const s of d.Shifts ?? []) pushInterval(out, s.StartDate, s.EndDate);
  return out;
}
export function overlapMinutes(a: Interval[], b: Interval[]): number {
  let total = 0;
  for (const x of a) for (const y of b) total += Math.max(0, Math.min(x.endMin, y.endMin) - Math.max(x.startMin, y.startMin));
  return total;
}
const mm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
export function boundsLabel(iv: Interval[]): string {
  if (!iv.length) return "";
  return `${mm(Math.min(...iv.map((i) => i.startMin)))}–${mm(Math.max(...iv.map((i) => i.endMin)))}`;
}
const KNOWN_NAMES_BY_ID: Record<number, string> = {
  113776: "Wiktor Duda",
};

/** "Maciej Janiszewski" → "Maciej J." (original formatFirstNameAndLastInitial). */
export function shortName(full: string, employeeId?: number | null): string {
  const fromId = employeeId != null ? KNOWN_NAMES_BY_ID[employeeId] : undefined;
  const resolved = fromId || full;
  const parts = resolved.replace(/\(Demo\)/gi, "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "Pracownik";
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  if (parts.length === 1 && cap(parts[0]!) === "Wiktor") return "Wiktor D.";
  return parts.length > 1 ? `${cap(parts[0]!)} ${parts[parts.length - 1]!.charAt(0).toUpperCase()}.` : cap(parts[0]!);
}
export interface Person { code: string; name: string; full_name?: string; employee_id?: number | null; attendance: GirAttendance[]; shift_days: GirShiftDay[] }
export interface Overlap { code: string; firstName: string; label: string; minutes: number }
export function overlapsOn(myAttendance: GirAttendance[], myShiftDays: GirShiftDay[], people: Person[], day: string): Overlap[] {
  const mine = intervalsOn(myAttendance, myShiftDays, day);
  if (!mine.length) return [];
  const out: Overlap[] = [];
  for (const p of people) {
    const theirs = intervalsOn(p.attendance, p.shift_days, day);
    const minutes = overlapMinutes(mine, theirs);
    if (minutes > 0) out.push({ code: p.code, firstName: p.code === "ME" ? p.name : shortName(p.full_name || p.name, p.employee_id), label: boundsLabel(p.code === "ME" ? mine : theirs), minutes });
  }
  return out;
}
