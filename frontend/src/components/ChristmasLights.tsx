import { useEffect, useState } from "react";

const BULB_COLORS = [
  "#FF3B30", // czerwony
  "#34C759", // zielony
  "#FFCC00", // złoty
  "#0A84FF", // niebieski
  "#AF52DE", // fioletowy
  "#FF9F0A", // pomarańczowy
];

export default function ChristmasLights() {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setTick((t) => (t + 1) % 100000);
    }, 600);
    return () => window.clearInterval(id);
  }, []);

  const topBottomCount = 12;
  const sideCount = 20;

  const renderBulb = (idx: number, side: "top" | "bottom" | "left" | "right") => {
    const color = BULB_COLORS[(idx + side.length) % BULB_COLORS.length];
    const lit = (tick + idx) % 3 !== 0;

    const posClass =
      side === "top"
        ? "flex-col items-center"
        : side === "bottom"
          ? "flex-col-reverse items-center"
          : side === "left"
            ? "flex-row items-center"
            : "flex-row-reverse items-center";

    const capClass =
      side === "top" || side === "bottom" ? "h-1 w-1.5" : "h-1.5 w-1";

    const bulbClass =
      side === "top" || side === "bottom" ? "h-2.5 w-2" : "h-2 w-2.5";

    return (
      <div key={`${side}-${idx}`} className={`flex ${posClass}`}>
        <span className={`${capClass} rounded-[1px] bg-zinc-700/90`} />
        <span
          className={`${bulbClass} rounded-full transition-all duration-500`}
          style={{
            backgroundColor: color,
            opacity: lit ? 1 : 0.3,
            boxShadow: lit
              ? `0 0 10px 2px ${color}, 0 0 22px 4px ${color}88`
              : "none",
          }}
        />
      </div>
    );
  };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-50 overflow-hidden select-none"
    >
      {/* Delikatna świąteczna poświata na obramówce ekranu */}
      <div
        className="absolute inset-0 rounded-[24px] md:rounded-none"
        style={{
          boxShadow:
            "inset 0 0 14px rgba(255, 59, 48, 0.22), inset 0 0 26px rgba(52, 199, 89, 0.16)",
        }}
      />

      {/* Górna krawędź */}
      <div className="absolute inset-x-0 top-0 flex justify-around px-3 pt-[env(safe-area-inset-top)]">
        <div className="absolute inset-x-0 top-0 h-[1.5px] bg-white/15" />
        {Array.from({ length: topBottomCount }, (_, i) => renderBulb(i, "top"))}
      </div>

      {/* Dolna krawędź */}
      <div className="absolute inset-x-0 bottom-0 flex justify-around px-3 pb-[env(safe-area-inset-bottom)]">
        <div className="absolute inset-x-0 bottom-0 h-[1.5px] bg-white/15" />
        {Array.from({ length: topBottomCount }, (_, i) => renderBulb(i, "bottom"))}
      </div>

      {/* Lewa krawędź */}
      <div className="absolute inset-y-0 left-0 flex flex-col justify-around py-4">
        <div className="absolute inset-y-0 left-0 w-[1.5px] bg-white/15" />
        {Array.from({ length: sideCount }, (_, i) => renderBulb(i, "left"))}
      </div>

      {/* Prawa krawędź */}
      <div className="absolute inset-y-0 right-0 flex flex-col justify-around py-4">
        <div className="absolute inset-y-0 right-0 w-[1.5px] bg-white/15" />
        {Array.from({ length: sideCount }, (_, i) => renderBulb(i, "right"))}
      </div>
    </div>
  );
}