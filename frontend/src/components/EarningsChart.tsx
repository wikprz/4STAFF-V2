import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Trophy } from "lucide-react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ErrorState, LoadingList } from "@/components/States";
import { apiGet } from "@/lib/api";
import { fmtHM, fmtPLN, POLISH_MONTHS, POLISH_MONTHS_SHORT } from "@/lib/format";
import { computeMetrics } from "@/lib/metrics";
import type { GirData, Settings } from "@/lib/types";
import { cn } from "@/lib/utils";

const MONTHS = 6;

interface MonthRow { key: string; label: string; title: string; worked: number; planned: number; workedSec: number; plannedSec: number; workedPay: number; plannedPay: number; current: boolean }

/** Hours and pay per month (last 6 months, current one incl. planned shifts); the best month is highlighted. */
export default function EarningsChart({ today, rate, settings, hidePay }: { today: string; rate: number; settings?: Settings; hidePay: boolean }) {
  const [metric, setMetric] = useState<"pay" | "hours">(hidePay ? "hours" : "pay");
  const shown = hidePay ? "hours" : metric;
  const months = useMemo(() => {
    const t = new Date(today + "T12:00:00");
    return Array.from({ length: MONTHS }, (_, i) => {
      const d = new Date(t.getFullYear(), t.getMonth() - (MONTHS - 1 - i), 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
  }, [today]);
  const from = `${months[0]!.y}-${String(months[0]!.m + 1).padStart(2, "0")}-01`;
  const q = useQuery({ queryKey: ["gir-history", from], queryFn: () => apiGet<GirData>(`/gir/data?date_from=${from}`), staleTime: 10 * 60_000 });

  const rows: MonthRow[] = useMemo(() => {
    if (!q.data) return [];
    const now = Date.now();
    return months.map(({ y, m }, i) => {
      const mt = computeMetrics(y, m, q.data.attendance, q.data.shift_days, rate, { settings, nowMs: now });
      const current = i === months.length - 1;
      const workedPay = Math.max(0, mt.earnedPay + mt.extraPay);
      const plannedPay = current ? mt.plannedPay : 0;
      const plannedSec = current ? mt.plannedSeconds : 0;
      return {
        key: `${y}-${m}`, label: POLISH_MONTHS_SHORT[m]!, title: `${POLISH_MONTHS[m]} ${y}`, current,
        workedSec: mt.workedSeconds, plannedSec, workedPay, plannedPay,
        worked: shown === "pay" ? +workedPay.toFixed(2) : +(mt.workedSeconds / 3600).toFixed(2),
        planned: shown === "pay" ? +plannedPay.toFixed(2) : +(plannedSec / 3600).toFixed(2),
      };
    });
  }, [q.data, months, rate, settings, shown]);

  // Best month = most actually worked (planned hours of the current month don't count).
  const best = rows.reduce<MonthRow | null>((b, r) => (r.worked > 0 && (!b || r.worked > b.worked) ? r : b), null);
  const fmt = (v: number) => (shown === "pay" ? fmtPLN(v) : fmtHM(v * 3600));

  return (
    <section className="ios-card mb-4 rounded-3xl p-4" data-testid="earnings-chart">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="font-bold">Ostatnie {MONTHS} miesięcy</h2>
        {!hidePay && (
          <div className="flex rounded-full bg-black/40 p-1">
            {(["pay", "hours"] as const).map((k) => (
              <button key={k} onClick={() => setMetric(k)} data-testid={`earnings-metric-${k}`}
                className={cn("rounded-full px-3 py-1 text-xs font-semibold transition-colors duration-150", metric === k ? "bg-accent-app text-white" : "text-zinc-400")}>
                {k === "pay" ? "Zarobki" : "Godziny"}
              </button>
            ))}
          </div>
        )}
      </div>
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} testId="earnings-error" />
        : q.isPending ? <LoadingList rows={1} testId="earnings-loading" />
        : (
          <>
            {best ? (
              <p className="mb-2 flex items-center gap-1.5 text-sm" data-testid="earnings-best-month">
                <Trophy className="size-4 text-ios-orange" /> Najlepszy: <span className="font-bold">{best.title}</span>
                <span className="text-zinc-400">· {hidePay ? fmtHM(best.workedSec) : `${fmtPLN(best.workedPay)} · ${fmtHM(best.workedSec)}`}</span>
              </p>
            ) : <p className="mb-2 text-xs text-zinc-500" data-testid="earnings-empty">Brak przepracowanych godzin w tym okresie.</p>}
            <div className="h-44" data-testid="earnings-bars">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rows} margin={{ top: 4, right: 0, left: -18, bottom: 0 }}>
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "#71717a", fontSize: 11 }} />
                  <YAxis tickLine={false} axisLine={false} tick={{ fill: "#52525b", fontSize: 10 }} width={48}
                    tickFormatter={(v: number) => (shown === "pay" ? `${Math.round(v)}` : `${Math.round(v)}h`)} />
                  <Tooltip<number, string, string> cursor={{ fill: "rgba(255,255,255,0.05)" }}
                    contentStyle={{ background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 12, fontSize: 12 }}
                    labelFormatter={(_l: string, p) => (p?.[0]?.payload as MonthRow | undefined)?.title ?? ""}
                    formatter={(v: number, name: string) => [fmt(v), name === "planned" ? "zaplanowane" : "przepracowane"]} />
                  <Bar dataKey="worked" stackId="m" radius={[0, 0, 6, 6]} isAnimationActive>
                    {rows.map((r) => <Cell key={r.key} fill={best?.key === r.key ? "var(--accent-color, #8B2CF5)" : "#3f3f46"} />)}
                  </Bar>
                  <Bar dataKey="planned" stackId="m" radius={[6, 6, 0, 0]} fill="rgba(10,132,255,0.45)" />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <ul className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-6" data-testid="earnings-month-list">
              {rows.map((r) => (
                <li key={r.key} className={cn("rounded-xl px-2 py-1.5 text-center", best?.key === r.key ? "bg-accent-soft ring-1 ring-accent-app/50" : "bg-black/35")} data-testid={`earnings-month-${r.key}`}>
                  <p className="text-[10px] text-zinc-400 uppercase">{r.label}{r.current ? " · teraz" : ""}</p>
                  <p className="text-xs font-bold">{fmt(r.worked + r.planned)}</p>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[10px] text-zinc-600">Według obecnej stawki{settings?.features.bonusesAndGroszki ? ", z premiami i groszkami" : ""}. Bieżący miesiąc zawiera zaplanowane zmiany (niebieskie).</p>
          </>
        )}
    </section>
  );
}
