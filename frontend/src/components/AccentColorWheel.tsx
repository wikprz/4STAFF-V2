import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const PRESET_SWATCHES = [
  { label: "Fiolet", hex: "#8B2CF5" },
  { label: "Róż", hex: "#F43F5E" },
  { label: "Pomarańcz", hex: "#F97316" },
  { label: "Żółty", hex: "#EAB308" },
  { label: "Zieleń", hex: "#22C55E" },
  { label: "Morski", hex: "#14B8A6" },
  { label: "Niebieski", hex: "#3B82F6" },
  { label: "Indygo", hex: "#6366F1" },
  { label: "Magenta", hex: "#EC4899" },
];

function normalizeHex(raw: string): string | null {
  if (!raw) return null;
  let hex = raw.trim();
  if (!hex.startsWith("#")) hex = "#" + hex;
  if (/^#[0-9A-Fa-f]{3}$/.test(hex)) {
    hex = "#" + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3];
  }
  return /^#[0-9A-Fa-f]{6}$/.test(hex) ? hex.toUpperCase() : null;
}

function hexToRgb(hex: string) {
  const num = parseInt(hex.replace("#", ""), 16);
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function rgbToHex(r: number, g: number, b: number) {
  return (
    "#" +
    [r, g, b]
      .map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

function hsvToRgb(h: number, s: number, v: number) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r1 = 0,
    g1 = 0,
    b1 = 0;

  if (h >= 0 && h < 60) { r1 = c; g1 = x; b1 = 0; }
  else if (h >= 60 && h < 120) { r1 = x; g1 = c; b1 = 0; }
  else if (h >= 120 && h < 180) { r1 = 0; g1 = c; b1 = x; }
  else if (h >= 180 && h < 240) { r1 = 0; g1 = x; b1 = c; }
  else if (h >= 240 && h < 300) { r1 = x; g1 = 0; b1 = c; }
  else { r1 = c; g1 = 0; b1 = x; }

  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

function rgbToHsv(r: number, g: number, b: number) {
  const rn = r / 255,
    gn = g / 255,
    bn = b / 255;
  const max = Math.max(rn, gn, bn),
    min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  const s = max === 0 ? 0 : d / max;
  const v = max;

  if (d !== 0) {
    switch (max) {
      case rn:
        h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
        break;
      case gn:
        h = ((bn - rn) / d + 2) * 60;
        break;
      case bn:
        h = ((rn - gn) / d + 4) * 60;
        break;
    }
  }
  return { h, s, v };
}

function applyLivePreview(hex: string) {
  const { r, g, b } = hexToRgb(hex);
  const root = document.documentElement.style;
  root.setProperty("--accent-color", hex);
  root.setProperty("--accent-soft", `rgba(${r}, ${g}, ${b}, 0.22)`);
}

interface Props {
  value: string;
  onChange: (hex: string) => void;
}

export default function AccentColorWheel({ value, onChange }: Props) {
  const normalized = normalizeHex(value) ?? "#8B2CF5";
  const [hsv, setHsv] = useState(() => {
    const { r, g, b } = hexToRgb(normalized);
    const res = rgbToHsv(r, g, b);
    return { ...res, v: Math.max(0.15, res.v) };
  });
  const [hexDraft, setHexDraft] = useState(normalized);

  const wheelRef = useRef<HTMLCanvasElement | null>(null);
  const barRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<"wheel" | "bar" | null>(null);
  const hsvRef = useRef(hsv);
  hsvRef.current = hsv;

  useEffect(() => {
    const norm = normalizeHex(value);
    if (!norm) return;
    setHexDraft(norm);
    const curRgb = hsvToRgb(hsvRef.current.h, hsvRef.current.s, hsvRef.current.v);
    const currentHex = rgbToHex(curRgb.r, curRgb.g, curRgb.b);
    if (norm !== currentHex) {
      const { r, g, b } = hexToRgb(norm);
      const next = rgbToHsv(r, g, b);
      setHsv({ ...next, v: Math.max(0.15, next.v) });
    }
  }, [value]);

  const drawWheel = useCallback((vVal: number) => {
    const canvas = wheelRef.current;
    if (!canvas) return;
    const size = 180;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const radius = size / 2;
    const imgData = ctx.createImageData(size, size);
    const data = imgData.data;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - radius;
        const dy = y - radius;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const idx = (y * size + x) * 4;
        if (dist <= radius) {
          let angle = Math.atan2(dy, dx) * (180 / Math.PI);
          if (angle < 0) angle += 360;
          const rgb = hsvToRgb(angle, dist / radius, vVal);
          data[idx] = rgb.r;
          data[idx + 1] = rgb.g;
          data[idx + 2] = rgb.b;
          data[idx + 3] = 255;
        } else {
          data[idx + 3] = 0;
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }, []);

  const drawBar = useCallback((hVal: number, sVal: number) => {
    const canvas = barRef.current;
    if (!canvas) return;
    canvas.width = 220;
    canvas.height = 16;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const full = hsvToRgb(hVal, sVal, 1);
    const low = hsvToRgb(hVal, sVal, 0.15);
    const grad = ctx.createLinearGradient(0, 0, canvas.width, 0);
    grad.addColorStop(0, `rgb(${low.r}, ${low.g}, ${low.b})`);
    grad.addColorStop(1, `rgb(${full.r}, ${full.g}, ${full.b})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }, []);

  useEffect(() => {
    drawWheel(hsv.v);
    drawBar(hsv.h, hsv.s);
  }, [hsv.h, hsv.s, hsv.v, drawWheel, drawBar]);

  const commitColor = useCallback(
    (nextHsv: { h: number; s: number; v: number }) => {
      setHsv(nextHsv);
      const rgb = hsvToRgb(nextHsv.h, nextHsv.s, nextHsv.v);
      const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
      setHexDraft(hex);
      applyLivePreview(hex);
      onChange(hex);
    },
    [onChange],
  );

  const pickWheel = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = wheelRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const radius = rect.width / 2;
      let dx = clientX - (rect.left + radius);
      let dy = clientY - (rect.top + radius);
      let dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > radius) {
        dx = (dx / dist) * radius;
        dy = (dy / dist) * radius;
        dist = radius;
      }
      let angle = Math.atan2(dy, dx) * (180 / Math.PI);
      if (angle < 0) angle += 360;
      commitColor({
        h: angle,
        s: Math.min(1, Math.max(0, dist / radius)),
        v: hsvRef.current.v,
      });
    },
    [commitColor],
  );

  const pickBar = useCallback(
    (clientX: number) => {
      const canvas = barRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0.15, (clientX - rect.left) / rect.width));
      commitColor({
        h: hsvRef.current.h,
        s: hsvRef.current.s,
        v: ratio,
      });
    },
    [commitColor],
  );

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (dragRef.current === "wheel") pickWheel(e.clientX, e.clientY);
      if (dragRef.current === "bar") pickBar(e.clientX);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!e.touches[0]) return;
      if (dragRef.current === "wheel") pickWheel(e.touches[0].clientX, e.touches[0].clientY);
      if (dragRef.current === "bar") pickBar(e.touches[0].clientX);
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("mouseup", onUp);
    window.addEventListener("touchend", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("touchend", onUp);
    };
  }, [pickWheel, pickBar]);

  const handleHexChange = (raw: string) => {
    setHexDraft(raw);
    const norm = normalizeHex(raw);
    if (norm) {
      const { r, g, b } = hexToRgb(norm);
      const next = rgbToHsv(r, g, b);
      setHsv({ ...next, v: Math.max(0.15, next.v) });
      applyLivePreview(norm);
      onChange(norm);
    }
  };

  const rad = (hsv.h * Math.PI) / 180;
  const rPct = hsv.s * 50;
  const brightPct = Math.round(hsv.v * 100);

  return (
    <div className="space-y-3" data-testid="settings-accent-wheel">
      <div className="flex flex-wrap gap-2" data-testid="settings-accent-presets">
        {PRESET_SWATCHES.map((sw) => {
          const active = normalized === sw.hex.toUpperCase();
          return (
            <button
              key={sw.hex}
              type="button"
              title={sw.label}
              aria-label={`Akcent ${sw.label} (${sw.hex})`}
              data-testid={`settings-accent-${sw.hex.slice(1)}`}
              onClick={() => {
                setHexDraft(sw.hex);
                const { r, g, b } = hexToRgb(sw.hex);
                const next = rgbToHsv(r, g, b);
                setHsv({ ...next, v: Math.max(0.15, next.v) });
                applyLivePreview(sw.hex);
                onChange(sw.hex);
              }}
              className={cn(
                "size-8 rounded-full border-2 transition-transform duration-150 hover:scale-110",
                active ? "border-white scale-105" : "border-transparent",
              )}
              style={{ backgroundColor: sw.hex }}
            />
          );
        })}
      </div>

      <div className="flex flex-col items-center gap-4 rounded-2xl bg-black/35 p-3.5 sm:flex-row">
        <div className="relative size-[160px] shrink-0 select-none touch-none">
          <canvas
            ref={wheelRef}
            onMouseDown={(e) => {
              dragRef.current = "wheel";
              pickWheel(e.clientX, e.clientY);
            }}
            onTouchStart={(e) => {
              if (!e.touches[0]) return;
              dragRef.current = "wheel";
              pickWheel(e.touches[0].clientX, e.touches[0].clientY);
            }}
            className="block size-full cursor-crosshair rounded-full"
          />
          <div
            className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-md"
            style={{
              left: `${50 + Math.cos(rad) * rPct}%`,
              top: `${50 + Math.sin(rad) * rPct}%`,
            }}
          />
        </div>

        <div className="w-full flex-1 space-y-3">
          <div>
            <div className="mb-1.5 flex justify-between text-[11px] font-semibold text-zinc-400">
              <span>Jasność</span>
              <span className="font-mono text-zinc-200">{brightPct}%</span>
            </div>
            <div className="relative h-4 overflow-hidden rounded-full border border-white/10 select-none touch-none">
              <canvas
                ref={barRef}
                onMouseDown={(e) => {
                  dragRef.current = "bar";
                  pickBar(e.clientX);
                }}
                onTouchStart={(e) => {
                  if (!e.touches[0]) return;
                  dragRef.current = "bar";
                  pickBar(e.touches[0].clientX);
                }}
                className="block size-full cursor-pointer"
              />
              <div
                className="pointer-events-none absolute top-0 h-full w-3 -translate-x-1/2 rounded-full border-2 border-white shadow"
                style={{ left: `${brightPct}%` }}
              />
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-[11px] font-semibold text-zinc-400">Kod koloru HEX:</span>
            <div className="flex items-center gap-2">
              <div
                className="size-9 shrink-0 rounded-xl border border-white/15"
                style={{ backgroundColor: normalized }}
              />
              <input
                type="text"
                maxLength={7}
                value={hexDraft}
                onChange={(e) => handleHexChange(e.target.value)}
                placeholder="#8B2CF5"
                data-testid="settings-accent-hex-input"
                className="w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2 font-mono text-xs font-bold text-white uppercase focus:border-accent-app focus:outline-none"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}