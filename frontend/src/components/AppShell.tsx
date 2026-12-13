import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { UserButton } from "@clerk/react";
import { CalendarClock, ClipboardList, Settings2, Users, Wifi, WifiOff } from "lucide-react";
import ChristmasLights from "@/components/ChristmasLights";
import OfflineBanner from "@/components/OfflineBanner";
import { useOnline } from "@/hooks/useOnline";
import { useApplyTheme, useGirData, useGirStatus, useSettings } from "@/hooks/useMe";
import { useReminders } from "@/hooks/useReminders";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/", label: "Godziny", icon: CalendarClock, id: "hours" },
  { to: "/requesty", label: "Wnioski", icon: ClipboardList, id: "requests" },
  { to: "/ekipa", label: "Znajomi", icon: Users, id: "friends" },
  { to: "/ustawienia", label: "Ustawienia", icon: Settings2, id: "settings" },
];

export const XMAS_LIGHTS_STORAGE_KEY = "4staff_xmas_lights";
export const XMAS_LIGHTS_EVENT = "4staff:xmas-lights-toggle";

export function isDecemberNow(): boolean {
  return new Date().getMonth() === 11;
}

export function getChristmasLightsEnabled(): boolean {
  try {
    return localStorage.getItem(XMAS_LIGHTS_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const online = useOnline();
  const status = useGirStatus();
  const settings = useSettings();
  useApplyTheme(settings.data);
  const girData = useGirData(!!status.data?.connected);
  useReminders(girData.data, settings.data);

  const [lightsOn, setLightsOn] = useState<boolean>(() => getChristmasLightsEnabled());

  useEffect(() => {
    const sync = () => setLightsOn(getChristmasLightsEnabled());
    window.addEventListener(XMAS_LIGHTS_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(XMAS_LIGHTS_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return (
    <div className="min-h-dvh bg-ios-bg">
      {lightsOn && <ChristmasLights />}
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-ios-bg/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5" data-testid="brand-logo">
            <img src="/logo.png" alt="" className="size-8 rounded-[10px]" />
            <div>
              <p className="text-lg leading-none font-bold tracking-tight">4Staff</p>
              <p className="mt-0.5 text-[11px] text-zinc-500" data-testid="header-employee-name">
                {status.data?.connected ? status.data.employee_name || status.data.email : "GIR Staff niepołączony"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1 text-[11px] text-zinc-500" data-testid="header-connection-status">
              {online ? <Wifi className="size-3.5 text-ios-green" /> : <WifiOff className="size-3.5 text-ios-orange" />}
              {online ? "Online" : "Offline"}
            </span>
            <UserButton />
          </div>
        </div>
        <nav className="mx-auto hidden max-w-3xl gap-1 px-4 pb-2 md:flex" data-testid="top-nav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === "/"} data-testid={`top-nav-${n.id}`}
              className={({ isActive }) => cn("flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors duration-150",
                isActive ? "bg-accent-app text-white" : "text-zinc-400 hover:bg-white/[0.06] hover:text-white")}>
              <n.icon className="size-4" /> {n.label}
            </NavLink>
          ))}
        </nav>
      </header>
      <OfflineBanner />
      <main className="mx-auto max-w-3xl px-4 pt-5 pb-28 md:pb-12">{children}</main>
      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-white/[0.08] bg-ios-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden" data-testid="bottom-nav">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === "/"} data-testid={`bottom-nav-${n.id}`}
            className={({ isActive }) => cn("flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors duration-150",
              isActive ? "text-accent-app" : "text-zinc-500")}>
            <n.icon className="size-5" /> {n.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}