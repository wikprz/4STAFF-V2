import { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiGet } from "@/lib/api";
import { colleagueName, computeBingoStats, fmtDateShort, fmtHM, POLISH_MONTHS } from "@/lib/format";
import type { Metrics } from "@/lib/metrics";
import type { GirColleague, ShiftNote } from "@/lib/types";
import { cn } from "@/lib/utils";

const DAY_LABELS = ["Pn", "Wt", "Śr", "Cz", "Pt", "So", "Nd"];

/** Port of renderWrappedStats(): records, weekday chart, colleague ranking (fetched on demand). */
export default function Wrapped({ year, month, metrics, selfId, notes }: { year: number; month: number; metrics: Metrics; selfId: number | null; notes: ShiftNote[] }) {
  const items = [...metrics.worked, ...metrics.planned];
  const [ranking, setRanking] = useState<{ key: string; list: { name: string; count: number }[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const monthKey = `${year}-${month}`;

  let longest = items[0];
  let total = 0;
  const weekday = [0, 0, 0, 0, 0, 0, 0];
  for (const it of items) {
    total += it.durationSec;
    if (!longest || it.durationSec > longest.durationSec) longest = it;
    weekday[(new Date(it.dateKey + "T12:00:00").getDay() + 6) % 7]! += it.durationSec;
  }
  const avg = items.length ? total / items.length : 0;
  // Bingo zmiany in this month: every completed line counts as one bingo.
  const prefix = `${year}-${String(month + 1).padStart(2, "0")}`;
  const bingoDays = notes.filter((n) => n.date.startsWith(prefix)).map((n) => ({ date: n.date, lines: computeBingoStats(n.bingo ?? []).lines })).filter((x) => x.lines > 0);
  const bingoTotal = bingoDays.reduce((a, x) => a + x.lines, 0);
  const bingoBest = bingoDays.reduce<{ date: string; lines: number } | null>((b, x) => (!b || x.lines > b.lines ? x : b), null);
  const max = Math.max(...weekday, 1);
  const peak = weekday.indexOf(Math.max(...weekday));
  const peakVal = weekday[peak] ?? 0;

  const fetchRanking = async () => {
    setLoading(true);
    const counts = new Map<string, number>();
    const days = [...new Set(metrics.worked.map((i) => i.dateKey))];
    try {
      const results = await Promise.all(
        days.map((day) => apiGet<{ Colleagues?: GirColleague[] }[]>(`/gir/colleagues?day=${day}`))
      );
      for (const segs of results) {
        const seen = new Set<string>();
        (Array.isArray(segs) ? segs : []).forEach((s) => (s.Colleagues ?? []).forEach((c) => {
          if (selfId != null && c.Id === selfId) return;
          const n = colleagueName(c);
          if (!seen.has(n)) { seen.add(n); counts.set(n, (counts.get(n) ?? 0) + 1); }
        }));
      }
      setRanking({ key: monthKey, list: [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 5) });
    } finally {
      setLoading(false);
    }
  };
  const top = ranking?.key === monthKey ? ranking.list : null;

  return (
    <section className="ios-card mt-4 space-y-4 rounded-3xl p-4" data-testid="wrapped-card">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-bold"><Sparkles className="size-4 text-accent-app" /> 4Staff Wrapped</h2>
        <span className="text-[11px] font-semibold text-zinc-400" data-testid="wrapped-month">{POLISH_MONTHS[month]} {year}</span>
      </div>
      <div className="grid grid-cols-3 gap-2" data-testid="wrapped-records">
        {[
          { label: "Najdłuższa", value: longest ? fmtHM(longest.durationSec) : "—", sub: longest ? fmtDateShort(longest.dateKey) : "brak", cls: "text-white" },
          { label: "Średnia", value: avg ? fmtHM(avg) : "—", sub: "na zmianę", cls: "text-accent-app" },
          { label: "Zmiany", value: String(items.length), sub: "w miesiącu", cls: "text-ios-green" },
        ].map((r) => (
          <div key={r.label} className="rounded-2xl border border-white/[0.06] bg-black/45 p-2.5 text-center">
            <p className="text-[10px] font-semibold text-zinc-400 uppercase">{r.label}</p>
            <p className={cn("mt-1 font-mono text-[15px] font-extrabold font-tabular", r.cls)}>{r.value}</p>
            <p className="mt-0.5 truncate text-[10px] text-zinc-500">{r.sub}</p>
          </div>
        ))}
      </div>
      <div className={cn("flex items-center gap-3 rounded-2xl border p-3", bingoTotal ? "border-amber-400/40 bg-gradient-to-r from-amber-500/20 via-yellow-400/10 to-transparent" : "border-white/[0.06] bg-black/45")} data-testid="wrapped-bingo">
        <span className={cn("flex size-12 shrink-0 flex-col items-center justify-center rounded-full border-2 font-extrabold", bingoTotal ? "animate-live-glow border-amber-300 bg-gradient-to-br from-yellow-300 to-amber-600 text-black shadow-[0_0_16px_rgba(251,191,36,0.45)]" : "border-white/10 bg-white/[0.04] text-zinc-500")} data-testid="wrapped-bingo-badge">
          <span className="text-[17px] leading-none">{bingoTotal}</span><span className="text-[7px] leading-none tracking-wider uppercase">bingo</span>
        </span>
        <div className="min-w-0">
          <p className={cn("text-sm font-bold", bingoTotal ? "text-amber-200" : "text-zinc-300")} data-testid="wrapped-bingo-count">
            {bingoTotal ? `🏆 Bingo trafione ${bingoTotal}× w tym miesiącu` : "Bez bingo w tym miesiącu"}
          </p>
          <p className="truncate text-[11px] text-zinc-400" data-testid="wrapped-bingo-detail">
            {bingoBest ? `${bingoDays.length} ${bingoDays.length === 1 ? "zmiana" : "zmian"} z bingo · rekord ${bingoBest.lines} ${bingoBest.lines === 1 ? "linia" : "linie"} (${fmtDateShort(bingoBest.date)})` : "Zaznaczaj Bingo zmiany w notatkach po zmianie."}
          </p>
        </div>
      </div>
      <div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-zinc-400 uppercase">Dni tygodnia</span>
          <span className="font-semibold text-accent-app" data-testid="wrapped-peak-day">{peakVal > 0 ? `Najwięcej: ${DAY_LABELS[peak]} (${(peakVal / 3600).toFixed(1)}h)` : "Brak danych"}</span>
        </div>
        <div className="grid h-20 grid-cols-7 items-end gap-1.5 pt-2" data-testid="wrapped-weekday-chart">
          {weekday.map((sec, i) => (
            <div key={i} className="flex h-full flex-col items-center justify-end gap-1">
              <div className={cn("w-full rounded-md transition-[height] duration-300", sec > 0 ? (i === peak ? "bg-accent-app" : "bg-accent-app/50") : "bg-white/[0.06]")}
                style={{ height: `${sec > 0 ? Math.max(14, Math.round((sec / max) * 100)) : 6}%` }} />
              <span className="text-[10px] text-zinc-500">{DAY_LABELS[i]}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-zinc-500">Ranking współpracowników</span>
          <Button size="sm" variant="secondary" disabled={loading || !metrics.worked.length} onClick={() => void fetchRanking()} data-testid="wrapped-fetch-ranking">
            {loading && <Loader2 className="size-3.5 animate-spin" />}{loading ? "Pobieranie..." : "Policz pełny ranking"}
          </Button>
        </div>
        {top && (top.length ? (
          <ol className="space-y-1.5" data-testid="wrapped-ranking">
            {top.map((c, i) => (
              <li key={c.name} className="flex items-center justify-between rounded-xl bg-black/40 px-3 py-2 text-sm">
                <span><span className="mr-2 font-mono text-accent-app">{i + 1}.</span>{c.name}</span>
                <span className="text-xs text-zinc-400">{c.count} {c.count === 1 ? "zmiana" : "zmian"} razem</span>
              </li>
            ))}
          </ol>
        ) : <p className="text-xs text-zinc-500" data-testid="wrapped-ranking-empty">Brak danych o współpracownikach.</p>)}
      </div>
    </section>
  );
}