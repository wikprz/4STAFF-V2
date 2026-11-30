import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { fmtDateShort, hhmm } from "@/lib/format";
import { onceKey, sendBrowserPush, serverPushOnThisDevice } from "@/lib/push";
import type { ChatMessage, GirData, LiveState, Settings } from "@/lib/types";

function getUpcomingDispoInfo(today: string) {
  const [y, m, d] = today.split("-").map(Number);
  const base = new Date(Date.UTC(y!, m! - 1, d!));
  const dow = base.getUTCDay();
  const daysUntilSunday = dow === 0 ? 0 : 7 - dow;

  const deadline = new Date(base);
  deadline.setUTCDate(base.getUTCDate() + daysUntilSunday);

  const firstOpen = new Date(deadline);
  firstOpen.setUTCDate(deadline.getUTCDate() + 9);

  const weekEnd = new Date(firstOpen);
  weekEnd.setUTCDate(firstOpen.getUTCDate() + 6);

  const fmt = (dt: Date) => `${String(dt.getUTCDate()).padStart(2, "0")}.${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
  return {
    dow,
    deadlineIso: deadline.toISOString().slice(0, 10),
    deadlineLabel: fmt(deadline),
    rangeLabel: `${fmt(firstOpen)}–${fmt(weekEnd)}`,
  };
}

/** Shift reminders, schedule-change, dispo deadline and team-chat notifications. */
export function useReminders(data: GirData | undefined, settings: Settings | undefined) {
  const server = serverPushOnThisDevice();
  const chatOn = !server && !!settings?.push_chat_messages && typeof Notification !== "undefined" && Notification.permission === "granted";
  const chat = useQuery({ queryKey: ["chat", "team"], queryFn: () => apiGet<ChatMessage[]>("/chat?channel=team"), enabled: chatOn, refetchInterval: 20_000 });

  const live = useQuery({ queryKey: ["live"], queryFn: () => apiGet<LiveState>("/live"), enabled: !!data });
  useEffect(() => {
    if (!data || !settings?.push_shift_reminder || server) return;
    const absent = new Set((live.data?.overrides ?? []).filter((o) => o.absent).map((o) => o.date));
    const check = () => {
      const now = Date.now();
      const lead = (settings.push_reminder_minutes || 60) * 60_000;
      for (const day of data.shift_days) for (const s of day.Shifts ?? []) {
        const start = new Date(s.StartDate).getTime();
        if (!absent.has(s.StartDate.slice(0, 10)) && !isNaN(start) && start > now && start - now <= lead) {
          const key = `shift_${s.Id}_${s.StartDate}`;
          if (onceKey(key)) void sendBrowserPush("Zbliża się zmiana", `${fmtDateShort(s.StartDate.slice(0, 10))} · ${hhmm(s.StartDate)}–${hhmm(s.EndDate)}`, key);
        }
      }
    };
    check();
    const t = setInterval(check, 30_000);
    return () => clearInterval(t);
  }, [data, settings?.push_shift_reminder, settings?.push_reminder_minutes, server, live.data]);

  // Przypomnienie o wrzuceniu dyspo (sterowane przez settings.push_dispo_reminder w MongoDB)
  useEffect(() => {
    if (!settings?.push_dispo_reminder || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const checkDispo = () => {
      const now = new Date();
      const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const info = getUpcomingDispoInfo(todayIso);
      if (info.dow === 6) {
        const key = `dispo_sat_${info.deadlineIso}`;
        if (onceKey(key)) {
          void sendBrowserPush(
            "Przypomnienie o dyspo 📅",
            `Wrzuć dyspozycyjność na ${info.rangeLabel} — termin mija jutro (nd ${info.deadlineLabel}) o 23:59.`,
            key,
          );
        }
      } else if (info.dow === 0 && now.getHours() >= 15) {
        const key = `dispo_sun_${info.deadlineIso}`;
        if (onceKey(key)) {
          void sendBrowserPush(
            "Ostatni dzwonek na dyspo ⏰",
            `Dziś o 23:59 zamyka się dyspo na ${info.rangeLabel}!`,
            key,
          );
        }
      }
    };
    checkDispo();
    const t = setInterval(checkDispo, 15 * 60_000);
    return () => clearInterval(t);
  }, [settings?.push_dispo_reminder]);

  useEffect(() => {
    if (!data?.schedule_diffs.length || !settings?.push_schedule_diff || !data.diffs_detected_at) return;
    if (!onceKey(`diff_${data.diffs_detected_at}`)) return;
    const preview = data.schedule_diffs.slice(0, 2).map((d) => `${fmtDateShort(d.date)}: ${d.text}`).join(" • ");
    void sendBrowserPush(`Zmiany w grafiku (${data.schedule_diffs.length})`, preview, "4staff-schedule-diff");
  }, [data, settings?.push_schedule_diff]);

  useEffect(() => {
    if (!chatOn || !chat.data?.length) return;
    const mark = "4staff_chat_seen_v1";
    const last = localStorage.getItem(mark);
    const newest = chat.data[chat.data.length - 1]!.created_at;
    localStorage.setItem(mark, newest);
    if (!last) return;
    const fresh = chat.data.filter((m) => !m.mine && m.created_at > last);
    if (fresh.length && (document.visibilityState !== "visible" || !location.pathname.startsWith("/ekipa"))) {
      const m = fresh[fresh.length - 1]!;
      void sendBrowserPush(fresh.length > 1 ? `Czat ekipy (${fresh.length} nowe)` : `Czat: ${m.sender_name}`, m.text, "4staff-team-chat");
    }
  }, [chat.data, chatOn]);
}