import type { MoodId } from "./types";

// Ports of the original config.js / api.js helpers.

export const POLISH_MONTHS = ["Styczeń", "Luty", "Marzec", "Kwiecień", "Maj", "Czerwiec", "Lipiec", "Sierpień", "Wrzesień", "Październik", "Listopad", "Grudzień"];
export const POLISH_MONTHS_SHORT = ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"];
export const POLISH_DAYS = ["Nd", "Pon", "Wt", "Śr", "Czw", "Pt", "Sob"];

export const ACCENT_PRESETS = ["#8B2CF5", "#F43F5E", "#F97316", "#EAB308", "#22C55E", "#14B8A6", "#3B82F6", "#6366F1", "#EC4899"];
export const MEDICOVER_PACKAGES = { gofit: { label: "goFIT", price: 107 }, fitmore: { label: "FIT&More", price: 133 } } as const;

export const DEFAULT_FEATURES: Record<string, boolean> = {
  bonusesAndGroszki: false,
  medicoverOption: true,
  liveShiftCard: true,
  copyScheduleText: true,
  hidePayAmounts: false,
  favoriteColleagues: true,
};
export const FEATURE_OPTIONS = [
  { key: "liveShiftCard", title: "Kafelek zmiany na żywo", desc: "Odliczanie do następnej zmiany i pasek postępu w trakcie pracy" },
  { key: "bonusesAndGroszki", title: "Premia i groszki w wypłacie", desc: "Pola na premię kwotową (zł) i groszki (1 szt. = 10 zł)" },
  { key: "medicoverOption", title: "Opcja Medicover w wypłacie", desc: "Wybór Tak/Nie oraz pakiety goFIT (107 zł) i FIT&More (133 zł)" },
  { key: "favoriteColleagues", title: "Ulubieni współpracownicy (⭐)", desc: "Przypinanie wybranych osób na górze listy i plakietki na zmianach" },
  { key: "copyScheduleText", title: "Kopiowanie grafiku jako tekst", desc: "Przycisk „Kopiuj tekst” nad listą zmian" },
  { key: "hidePayAmounts", title: "Tryb prywatny (ukryj kwoty)", desc: "Zastępuje zarobki i stawkę symbolem „•••”" },
];

export type RequestKind = "day_off" | "work" | "not_before" | "not_after" | "working_period";
export const REQUEST_KIND_LABELS: Record<RequestKind, string> = {
  day_off: "Wolne",
  work: "Praca (chcę pracować)",
  not_before: "Nie przed godziną",
  not_after: "Nie po godzinie",
  working_period: "Zmiana od – do",
};
export const REQUEST_TEMPLATES: { id: string; label: string; kind: RequestKind; time?: string; start?: string; end?: string; reason: string }[] = [
  { id: "free", label: "Wolny dzień", kind: "day_off", reason: "" },
  { id: "school", label: "Uczelnia (<15:30)", kind: "not_before", time: "15:30", reason: "Uczelnia" },
  { id: "afternoon", label: "Popołudnia (<14:00)", kind: "not_before", time: "14:00", reason: "" },
  { id: "morning", label: "Rano (08:00–16:00)", kind: "working_period", start: "08:00", end: "16:00", reason: "" },
  { id: "until17", label: "Maks do 17:00", kind: "not_after", time: "17:00", reason: "" },
  { id: "want_work", label: "Chcę pracować", kind: "work", reason: "" },
];

export function buildTypeCode(kind: RequestKind, time: string, start: string, end: string): string {
  if (kind === "work") return "11111";
  if (kind === "day_off") return "00000";
  if (kind === "not_before" || kind === "not_after") {
    const v = time.replace(":", "");
    if (v.length !== 4) throw new Error("Wybierz poprawną godzinę.");
    return `${kind === "not_before" ? "<" : ">"}${v}`;
  }
  const s = start.replace(":", "");
  const e = end.replace(":", "");
  if (s.length !== 4 || e.length !== 4) throw new Error("Wybierz poprawny przedział godzin.");
  return `$${s}${e}`;
}

export function decodeTypeOfRequest(code: string): string {
  const c = String(code || "").trim();
  if (c === "11111") return "Pracuj";
  if (c === "00000") return "`Nie pracuj";
  if (c.startsWith("<") && c.length >= 5) return `Nie przed ${c.slice(1, 3)}:${c.slice(3, 5)}`;
  if (c.startsWith(">") && c.length >= 5) return `Nie po ${c.slice(1, 3)}:${c.slice(3, 5)}`;
  if (c.startsWith("$") && c.length >= 9) return `Zmiana ${c.slice(1, 3)}:${c.slice(3, 5)} – ${c.slice(5, 7)}:${c.slice(7, 9)}`;
  return c || "Inny wniosek";
}

export function requestStateMeta(state: number): { label: string; cls: string } {
  if (Number(state) === 1) return { label: "Zatwierdzony", cls: "bg-ios-green/15 text-ios-green border-ios-green/25" };
  if (Number(state) === 2) return { label: "Odrzucony", cls: "bg-ios-red/15 text-ios-red border-ios-red/25" };
  return { label: "Oczekuje", cls: "bg-ios-orange/15 text-ios-orange border-ios-orange/25" };
}

export const ymd = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
export const dateKey = (iso: string) => (iso || "").slice(0, 10);
export const hhmm = (iso: string) => (!iso || iso.length < 16 ? "--:--" : iso.slice(11, 16));

export function fmtDateShort(key: string): string {
  const d = new Date(key + "T12:00:00");
  return `${POLISH_DAYS[d.getDay()]}, ${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}`;
}
export function fmtRequestDate(key: string): string {
  const d = new Date(key + "T12:00:00");
  return `${d.getDate()} ${POLISH_MONTHS_SHORT[d.getMonth()]} • ${POLISH_DAYS[d.getDay()]}`;
}
export function fmtHM(seconds: number): string {
  const total = Math.round(seconds / 60);
  return `${Math.floor(total / 60)}h ${String(total % 60).padStart(2, "0")}m`;
}
export const fmtPLN = (v: number) => v.toFixed(2).replace(".", ",") + " zł";
export function fmtCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (d > 0) return `${d}d ${h}h ${String(m).padStart(2, "0")}m`;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m ${String(sec).padStart(2, "0")}s`;
  return `${m}m ${String(sec).padStart(2, "0")}s`;
}
export function fmtSyncClock(iso: string): string {
  if (!iso) return "brak danych";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "brak danych";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}, ${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function colleagueName(c: { Id?: number; Name?: string; Surname?: string }): string {
  const cap = (w?: string) => (w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : "");
  return [cap(c.Name), cap(c.Surname)].filter(Boolean).join(" ").trim() || `Ukryty pracownik #${c.Id ?? "?"}`;
}
/** GIR profile photo → <img src> (original buildColleagueAvatarSrc): URL, relative path or raw base64. */
export function colleagueAvatarSrc(raw?: string | null): string | null {
  const img = String(raw ?? "").trim();
  if (!img || ["null", "undefined", "none", "false"].includes(img.toLowerCase())) return null;
  if (img.startsWith("data:image/") || img.startsWith("https://") || img.startsWith("http://")) return img;
  // GIR sends raw base64 — a JPEG starts with "/9j/", so test base64 BEFORE treating "/…" as a relative path.
  const base64 = img.length >= 64 && /^[A-Za-z0-9+/=\s]+$/.test(img);
  if (!base64) return img.startsWith("/") && !img.startsWith("//") ? img : null;
  const mime = img.startsWith("iVBOR") ? "image/png" : img.startsWith("UklGR") ? "image/webp" : img.startsWith("R01GOD") ? "image/gif" : "image/jpeg";
  return `data:${mime};base64,${img}`;
}
export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";
}
export function newClientKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}


export const SHIFT_MOODS: { id: MoodId; emoji: string; label: string; cls: string }[] = [
  { id: "chill", emoji: "😎", label: "Zajebiście", cls: "bg-ios-green/15 text-ios-green border-ios-green/30" },
  { id: "good", emoji: "🙂", label: "Dobrze", cls: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30" },
  { id: "neutral", emoji: "😐", label: "Normalnie", cls: "bg-white/[0.08] text-zinc-200 border-white/[0.15]" },
  { id: "hard", emoji: "😓", label: "Ciężko", cls: "bg-ios-orange/15 text-ios-orange border-ios-orange/35" },
  { id: "death", emoji: "🤡", label: "Kryzys", cls: "bg-ios-red/15 text-ios-red border-ios-red/35" },
  { id: "burnout", emoji: "💀", label: "Zwalniam się", cls: "bg-ios-red/15 text-ios-red border-ios-red/35" },
];
export const SHIFT_NOTE_QUICK_TAGS = ["#Kanał", "#Spokojnie", "#Udar", "#Zwalniamsię", "#JezusMalusieńki", "#Audyt", "#Józef", "#Burdel"];
export const NOTE_MAX = 280;

export const SHIFT_BINGO_ITEMS: { num: number; label: string; isFree?: boolean }[] = [
  "Czy to jest moje zamówienie?", "Kyrie Elejson.", "Chcę pałkę a nie części/odwrotnie.", "Zamówienie na ostatnią chwilę.", "5 minut na płacz.",
  "Ta sama osoba zamawia drugi raz.", "Zjawiska paranormalne.", "GRAWITACJA", "Kanał na wszystkim.", "\"Zwalniam się\".", "Zadanie bojowe.",
  "Obcokrajowcy.", "Klient zrezygnował", "\"Można zamówić?\" (po 21).", "Ktoś się wpycha w kolejkę.", "coś za mało/nieświeże/ nie pasuje",
  "Kucharz nie usłyszał i nie smaży mięsa.", "\"Chcę być obsłużony na kasie!\".", "Czy możemy zamienić?", "Karen.", "Stypa w ciul.",
  "Przekręty na kasie.", "Coś wege.", "Czy można gotówką?", "FREE SPACE.", "Oparzenie pracownika.", "Stały klient.", "Kij w dupie.",
  "Chcę spersonalizować...", "Jebnę kawusię i będzie git.", "100 wingsa schodzi.", "Kanał na kentucky.", "Ale tu zimno/gorąco dzisiaj.",
  "Coś łagodnego.", "\"Ale ja nie umiem przy ekranie\".", "Odchrząknięcie.", "\"Te frytki są solone?!\"", "Refil bez refila.",
  "Przekręcenie nazwy.", "Zamawiają i nie przychodzą.", "Ktoś ukradł zamówienie.", "System cyrkuje.", "Mała dolewka a nie wielka.",
  "\"To są duże frytki?!\"", "Festiwal Menadżera! >(3).", "Miła osoba (wow)", "Nie wiedzą co zamawiają.", "Przekręcenie numerka przy krzyczeniu.",
  "Wyjeb się na to.",
].map((label, i) => ({ num: i + 1, label, isFree: i + 1 === 25 }));

/** Port of computeBingoStats(): 7 rows + 7 columns + 2 diagonals on the 7×7 card; 25 is always marked. */
export function computeBingoStats(raw: number[]): { nums: number[]; lines: number; bestLine: number; winning: Set<number> } {
  const nums = [...new Set([25, ...raw.filter((n) => Number.isInteger(n) && n >= 1 && n <= 49)])].sort((a, b) => a - b);
  const set = new Set(nums);
  const lines: number[][] = [];
  for (let r = 0; r < 7; r++) lines.push(Array.from({ length: 7 }, (_, c) => r * 7 + c + 1));
  for (let c = 0; c < 7; c++) lines.push(Array.from({ length: 7 }, (_, r) => r * 7 + c + 1));
  lines.push(Array.from({ length: 7 }, (_, i) => i * 7 + i + 1), Array.from({ length: 7 }, (_, i) => i * 7 + (6 - i) + 1));
  let count = 0, best = 0;
  const winning = new Set<number>();
  for (const line of lines) {
    const hits = line.filter((n) => set.has(n)).length;
    best = Math.max(best, hits);
    if (hits === 7) { count++; line.forEach((n) => winning.add(n)); }
  }
  return { nums, lines: count, bestLine: best, winning };
}

// Jobs shown in "Kto pracuje": people who always work the same job, and people whose job varies (picked by hand per day).
export const FIXED_COLLEAGUE_JOBS: Record<number, string> = { 2569: "1 MGR", 2568: "1 MGR", 112245: "8 KIT", 98360: "3 RUN",98346: "3 RUN" };
export const CHOOSABLE_JOB_COLLEAGUES = new Set([2287, 2300, 2301]); // Sandra Proń, Monika Jędryka, Izabela Borowik
export const CHOOSABLE_JOBS = ["1 MGR", "3 RUN", "7 SER"] as const;
