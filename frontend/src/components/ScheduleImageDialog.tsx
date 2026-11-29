import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fmtHM, POLISH_MONTHS } from "@/lib/format";
import { computeMetrics, type MonthItem } from "@/lib/metrics";
import type { GirAttendance, GirShiftDay } from "@/lib/types";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Niedziela", "Poniedziałek", "Wtorek", "Środa", "Czwartek", "Piątek", "Sobota"];
const WD_UPPER = ["ND", "PN", "WT", "ŚR", "CZ", "PT", "SB"];
const W = 572;

const addDays = (k: string, n: number) => {
  const d = new Date(k + "T12:00:00");
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
const tuesdayOf = (k: string) => {
  const d = new Date(k + "T12:00:00");
  return addDays(k, -((d.getDay() - 2 + 7) % 7));
};
const dm = (k: string) => `${k.slice(8, 10)}.${k.slice(5, 7)}`;

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

function header(ctx: CanvasRenderingContext2D, accent: string, title: string, sub: string) {
  rr(ctx, 24, 18, 48, 48, 14, accent);
  ctx.fillStyle = "#fff";
  ctx.font = "800 20px -apple-system, Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("4S", 48, 43);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.font = "800 24px -apple-system, Inter, sans-serif";
  ctx.fillText(title, 84, 18);
  ctx.fillStyle = "#A1A1AA";
  ctx.font = "500 14px -apple-system, Inter, sans-serif";
  ctx.fillText(sub, 84, 50);
}

function summary(ctx: CanvasRenderingContext2D, y: number, accent: string, items: MonthItem[]) {
  rr(ctx, 24, y, W - 48, 70, 18, "#1C1C1E");
  const worked = items.filter((i) => i.type === "worked").length;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#A1A1AA";
  ctx.font = "700 11px -apple-system, Inter, sans-serif";
  ctx.fillText("PODSUMOWANIE GRAFIKU", 44, y + 13);
  ctx.fillStyle = "#fff";
  ctx.font = "800 18px -apple-system, Inter, sans-serif";
  const n = items.length;
  ctx.fillText(`${n} ${n === 1 ? "zmiana" : n >= 2 && n <= 4 ? "zmiany" : "zmian"} · ${fmtHM(items.reduce((a, b) => a + b.durationSec, 0))}`, 44, y + 34);
  ctx.textAlign = "right";
  ctx.font = "600 12px -apple-system, Inter, sans-serif";
  ctx.fillStyle = "#30D158";
  ctx.fillText(`• Przepracowane (${worked})`, W - 44, y + 18);
  ctx.fillStyle = accent;
  ctx.fillText(`• Zaplanowane (${n - worked})`, W - 44, y + 38);
  ctx.textAlign = "center";
  ctx.fillStyle = "#52525B";
  ctx.font = "500 11px -apple-system, Inter, sans-serif";
  ctx.fillText("Wygenerowano w 4Staff", W / 2, y + 84);
}

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  attendance: GirAttendance[];
  shiftDays: GirShiftDay[];
  ownerName: string;
  year: number;
  month: number;
  today: string;
}

export default function ScheduleImageDialog(p: Props) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null); // callback ref: the dialog mounts its content after open
  const [mode, setMode] = useState<"week" | "month">("week");
  const [weekStart, setWeekStart] = useState(() => tuesdayOf(p.today));
  const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent-color").trim() || "#8B2CF5";

  const byDay = useMemo(() => {
    const map = new Map<string, MonthItem[]>();
    const months = new Set<string>();
    const addMonth = (k: string) => months.add(k.slice(0, 7));
    [p.today, weekStart, addDays(weekStart, 6), `${p.year}-${String(p.month + 1).padStart(2, "0")}-01`].forEach(addMonth);
    for (const ym of months) {
      const m = computeMetrics(Number(ym.slice(0, 4)), Number(ym.slice(5)) - 1, p.attendance, p.shiftDays, 0, { nowMs: Date.now() });
      for (const it of [...m.worked, ...m.planned]) map.set(it.dateKey, [...(map.get(it.dateKey) ?? []).filter((x) => x.key !== it.key), it]);
    }
    return map;
  }, [p.attendance, p.shiftDays, p.today, p.year, p.month, weekStart]);

  useEffect(() => {
    if (!p.open || !canvas) return;
    const ctx = canvas.getContext("2d")!;
    const scale = 2;
    if (mode === "week") {
      const rowH = 68, gap = 8, top = 96;
      const H = top + 7 * rowH + 6 * gap + 130;
      canvas.width = W * scale; canvas.height = H * scale;
      ctx.scale(scale, scale);
      ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
      header(ctx, accent, "Grafik tygodniowy", `${p.ownerName} · ${dm(weekStart)}–${dm(addDays(weekStart, 6))} (Wt–Pn)`);
      const all: MonthItem[] = [];
      for (let i = 0; i < 7; i++) {
        const k = addDays(weekStart, i);
        const y = top + i * (rowH + gap);
        const items = (byDay.get(k) ?? []).sort((a, b) => a.sortKey.localeCompare(b.sortKey));
        all.push(...items);
        rr(ctx, 24, y, W - 48, rowH, 18, "#1C1C1E");
        ctx.textAlign = "left"; ctx.textBaseline = "top";
        ctx.fillStyle = "#fff"; ctx.font = "700 16px -apple-system, Inter, sans-serif";
        ctx.fillText(WEEKDAYS[new Date(k + "T12:00:00").getDay()]!, 44, y + 14);
        ctx.fillStyle = "#71717A"; ctx.font = "500 13px -apple-system, Inter, sans-serif";
        ctx.fillText(`${Number(k.slice(8))} ${POLISH_MONTHS[Number(k.slice(5, 7)) - 1]!.toLowerCase()}`, 44, y + 37);
        ctx.textAlign = "right";
        if (items.length) {
          const it = items[0]!;
          ctx.fillStyle = it.type === "worked" ? "#30D158" : "#fff"; ctx.font = "800 18px ui-monospace, monospace";
          ctx.fillText(`${it.start} – ${it.end}`, W - 44, y + 14);
          ctx.fillStyle = "#A1A1AA"; ctx.font = "500 12px -apple-system, Inter, sans-serif";
          ctx.fillText(it.job ? `${fmtHM(it.durationSec)} · ${it.job}` : fmtHM(it.durationSec), W - 44, y + 40);
        } else {
          ctx.fillStyle = "#52525B"; ctx.font = "600 14px -apple-system, Inter, sans-serif"; ctx.textBaseline = "middle";
          ctx.fillText("Dzień wolny", W - 44, y + rowH / 2);
        }
      }
      summary(ctx, top + 7 * rowH + 6 * gap + 16, accent, all);
    } else {
      const first = `${p.year}-${String(p.month + 1).padStart(2, "0")}-01`;
      const daysIn = new Date(p.year, p.month + 1, 0).getDate();
      const lead = (new Date(first + "T12:00:00").getDay() - 2 + 7) % 7;
      const rows = Math.ceil((lead + daysIn) / 7);
      const cellW = 64, cellH = 66, gap = 6, gridW = 7 * cellW + 6 * gap, left = Math.round((W - gridW) / 2), top = 120;
      const sumY = top + rows * cellH + (rows - 1) * gap + 16;
      const H = sumY + 118;
      canvas.width = W * scale; canvas.height = H * scale;
      ctx.scale(scale, scale);
      ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
      header(ctx, accent, `${POLISH_MONTHS[p.month]} ${p.year}`, `${p.ownerName} · Tydzień Wt–Pn`);
      ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.fillStyle = "#71717A"; ctx.font = "700 11px -apple-system, Inter, sans-serif";
      for (let i = 0; i < 7; i++) ctx.fillText(WD_UPPER[(i + 2) % 7]!, left + i * (cellW + gap) + cellW / 2, top - 20);
      const all: MonthItem[] = [];
      for (let d = 1; d <= daysIn; d++) {
        const idx = lead + d - 1;
        const x = left + (idx % 7) * (cellW + gap), y = top + Math.floor(idx / 7) * (cellH + gap);
        const k = `${first.slice(0, 8)}${String(d).padStart(2, "0")}`;
        const it = (byDay.get(k) ?? [])[0];
        if (it) all.push(...(byDay.get(k) ?? []));
        rr(ctx, x, y, cellW, cellH, 12, it ? (it.type === "worked" ? "rgba(48,209,88,0.16)" : "#1C1C1E") : "#0A0A0C");
        ctx.textAlign = "left"; ctx.fillStyle = it ? "#fff" : "#52525B"; ctx.font = "700 11px -apple-system, Inter, sans-serif";
        ctx.fillText(String(d), x + 8, y + 6);
        ctx.textAlign = "center";
        if (it) {
          ctx.font = "700 11px ui-monospace, monospace"; ctx.fillStyle = it.type === "worked" ? "#30D158" : "#fff";
          ctx.fillText(it.start, x + cellW / 2, y + 23); ctx.fillText(it.end, x + cellW / 2, y + 36);
          ctx.fillStyle = "#A1A1AA"; ctx.font = "500 10px -apple-system, Inter, sans-serif";
          ctx.fillText(fmtHM(it.durationSec), x + cellW / 2, y + 50);
        } else {
          ctx.fillStyle = "#3F3F46"; ctx.font = "500 10px -apple-system, Inter, sans-serif"; ctx.fillText("wolne", x + cellW / 2, y + cellH / 2 + 2);
        }
      }
      summary(ctx, sumY, accent, all);
    }
  }, [canvas, p.open, mode, weekStart, byDay, p.ownerName, p.year, p.month, accent]);

  const fileName = mode === "week" ? `4staff-grafik-${weekStart}.png` : `4staff-grafik-${p.year}-${String(p.month + 1).padStart(2, "0")}.png`;
  const download = () => {
    const a = document.createElement("a");
    a.href = canvas!.toDataURL("image/png");
    a.download = fileName;
    a.click();
  };
  const share = () => canvas!.toBlob(async (blob) => {
    if (!blob) return;
    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: "Mój grafik — 4Staff" }); } catch { /* user cancelled */ }
    } else download();
  }, "image/png");

  return (
    <Dialog open={p.open} onOpenChange={p.onOpenChange}>
      <DialogContent className="ios-card max-h-[94dvh] overflow-y-auto sm:max-w-lg" data-testid="schedule-image-dialog">
        <DialogHeader>
          <DialogTitle>Grafik jako obrazek</DialogTitle>
          <DialogDescription>Do wysłania na Messengerze albo wrzucenia na Story.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between gap-2">
          <div className="flex rounded-full bg-black/40 p-1">
            {(["week", "month"] as const).map((m) => (
              <button key={m} onClick={() => setMode(m)} data-testid={`schedule-image-mode-${m}`}
                className={cn("rounded-full px-3 py-1 text-xs font-semibold transition-colors duration-150", mode === m ? "bg-accent-app text-white" : "text-zinc-400")}>
                {m === "week" ? "Tydzień" : "Miesiąc"}
              </button>
            ))}
          </div>
          {mode === "week" && (
            <div className="flex items-center">
              <Button variant="ghost" size="icon-sm" aria-label="Poprzedni tydzień" onClick={() => setWeekStart((w) => addDays(w, -7))} data-testid="schedule-image-prev-week"><ChevronLeft className="size-4" /></Button>
              <span className="font-mono text-xs" data-testid="schedule-image-week">{dm(weekStart)}–{dm(addDays(weekStart, 6))}</span>
              <Button variant="ghost" size="icon-sm" aria-label="Następny tydzień" onClick={() => setWeekStart((w) => addDays(w, 7))} data-testid="schedule-image-next-week"><ChevronRight className="size-4" /></Button>
            </div>
          )}
        </div>
        <canvas ref={setCanvas} className="w-full rounded-2xl border border-white/10" data-testid="schedule-image-canvas" />
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={download} data-testid="schedule-image-download"><Download className="size-4" /> Pobierz PNG</Button>
          <Button onClick={share} data-testid="schedule-image-share"><Share2 className="size-4" /> Udostępnij</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
