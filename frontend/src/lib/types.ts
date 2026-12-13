// Hand-written mirrors of backend/models/staff.py + raw GIR Staff shapes (passed through unchanged).

export interface GirShift {
  Id: number;
  StartDate: string;
  EndDate: string;
  UnitDescription?: string;
  JobAbbr?: string;
  JobDescription?: string;
  JobColor?: string;
}
export interface GirShiftDay {
  BusinessDate: string;
  Shifts: GirShift[];
}
export interface GirAttendance {
  EntryDate: string;
  ExitDate: string;
  BusinessDate: string;
  UnitName?: string;
  ComputableTime?: number;
  NetComputableTime: number;
  Breaks?: { TotalTime: number }[];
}
export interface GirShiftRequest {
  EmployeeId: number;
  BusinessDate: string;
  TypeOfRequest: string;
  ShiftRequestDate: string;
  ReasonRequest: string;
  State: number;
  IsScheduledShifts: boolean;
  IsNew: boolean;
}
export interface GirColleague {
  Id: number;
  Name?: string;
  Surname?: string;
  ShiftStart?: string;
  ShiftEnd?: string;
  JobAbbr?: string;
  JobColor?: string;
  Image?: string | null; // GIR profile photo (URL or base64)
  Hidden?: boolean; // GIR hides the name → "Ukryty"
  Alias?: boolean; // name filled from the original EMPLOYEE_ALIASES
}

export interface GirConnectIn { email: string; pin: string }
export interface GirStatus {
  connected: boolean;
  demo: boolean;
  email: string;
  employee_id: number | null;
  employee_name: string;
  connected_at: string;
  today: string;
  imported_identities: number;
}
export interface ScheduleDiff { type: "added" | "removed" | "changed"; date: string; text: string }
export interface GirData {
  shift_days: GirShiftDay[];
  attendance: GirAttendance[];
  employee_name: string;
  fetched_at: string;
  schedule_diffs: ScheduleDiff[];
  diffs_detected_at: string;
}
export interface ShiftRequestsIn { dates: string[]; type_code: string; reason: string; client_key: string }
export interface DateResult { date: string; ok: boolean; error: string }
export interface ShiftRequestsOut { results: DateResult[]; ok_count: number; error_count: number }

export interface Settings {
  hourly_rate: number;
  bonuses: Record<string, { bonusZl?: number; groszki?: number }>;
  medicover_active: boolean;
  medicover_pkg: "gofit" | "fitmore";
  features: Record<string, boolean>;
  accent_color: string;
  bg_tint_hue: number;
  bg_tint_strength: number;
  push_shift_reminder: boolean;
  push_reminder_minutes: number;
  push_schedule_diff: boolean;
  push_dispo_reminder: boolean;
}
export interface ShareProfile { enabled: boolean; share_pay: boolean; share_hours: boolean; share_notes: boolean; code: string; last_sync: string }
export interface ShareUpdate { enabled: boolean; share_pay: boolean; share_hours: boolean; share_notes: boolean }
export interface FriendAdd { code: string }
export interface Friend {
  code: string;
  name: string;
  full_name: string;
  employee_id: number | null;
  available: boolean;
  share_pay: boolean;
  share_hours: boolean;
  share_notes: boolean;
  hourly_rate: number | null;
  updated_at: string;
  shift_days: GirShiftDay[];
  attendance: GirAttendance[];
  notes: ShiftNote[];
}

export type MoodId = "chill" | "good" | "neutral" | "hard" | "death" | "burnout";
export interface ShiftNoteIn { mood: MoodId | null; text: string; tags: string[]; bingo: number[] }
export interface ShiftNote extends ShiftNoteIn { date: string; updated_at: string }

export interface PushKeys { p256dh: string; auth: string }
export interface PushSubscriptionIn { endpoint: string; keys: PushKeys }
export interface PushUnsubscribeIn { endpoint: string }
export interface PushConfig { public_key: string; devices: number }
export interface PushTestOut { sent: number }

export interface LiveOverrideIn { absent: boolean; start_time: string; end_time: string }
export interface LiveOverride extends LiveOverrideIn { date: string }
export interface ManualShiftIn { start_time: string; end_time: string; label: string }
export interface ManualShift extends ManualShiftIn { date: string }
export interface LiveState { overrides: LiveOverride[]; manual: ManualShift[] }

export interface Favorites { ids: number[] }

export type ChoosableJob = "1 MGR" | "3 RUN" | "7 SER";
export interface ColleagueJobIn { job: ChoosableJob | null }
export interface ColleagueJobs { day: string; jobs: Record<string, string> }
```[cite: 5]

### 2. Zaktualizowany `Settings.tsx` (bez `push_chat_messages`)

```tsx
import { useEffect, useState } from "react";
import AccentColorWheel from "@/components/AccentColorWheel";
import { XMAS_LIGHTS_EVENT, XMAS_LIGHTS_STORAGE_KEY, getChristmasLightsEnabled, isDecemberNow } from "@/components/AppShell";
import { Bell, Loader2, LogOut, Unlink } from "lucide-react";
import { useClerk } from "@clerk/react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorState, LoadingList } from "@/components/States";
import { useApiMutation, useGirStatus, useSettings } from "@/hooks/useMe";
import { useOnline } from "@/hooks/useOnline";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError, apiGet, send } from "@/lib/api";
import { ACCENT_PRESETS, DEFAULT_FEATURES, FEATURE_OPTIONS, MEDICOVER_PACKAGES, POLISH_MONTHS } from "@/lib/format";
import { notifyError } from "@/lib/notify";
import {
  createServerSubscription, currentServerSubscription, dropServerSubscription, pushPermission, requestPushPermission,
  sendBrowserPush, serverPushOnThisDevice, serverPushSupported,
} from "@/lib/push";
import { queryClient } from "@/lib/queryClient";
import type { GirStatus, PushConfig, PushSubscriptionIn, PushTestOut, PushUnsubscribeIn, Settings } from "@/lib/types";
import { cn } from "@/lib/utils";

void ACCENT_PRESETS;

/** Web Push on this device: reminders arrive even when 4Staff is fully closed. */
function ServerPush({ onPerm }: { onPerm: (p: NotificationPermission | "unsupported") => void }) {
  const online = useOnline();
  const supported = serverPushSupported();
  const config = useQuery({ queryKey: ["push-config"], queryFn: () => apiGet<PushConfig>("/push/config"), enabled: supported });
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!supported) return;
    void currentServerSubscription().then((s) => setOn(!!s && serverPushOnThisDevice()));
  }, [supported]);
  const test = useApiMutation(() => send<PushTestOut>("POST", "/push/test"), {
    success: (d) => (d.sent ? "Wysłano — powiadomienie przyjdzie za chwilę" : "Nie udało się dostarczyć — włącz ponownie na tym urządzeniu"), invalidate: [["push-config"]],
  });

  const toggle = async () => {
    setBusy(true);
    try {
      if (on) {
        const endpoint = await dropServerSubscription();
        if (endpoint) await send<PushConfig>("POST", "/push/unsubscribe", { endpoint } satisfies PushUnsubscribeIn);
        setOn(false);
        toast.success("Wyłączono powiadomienia przy zamkniętej aplikacji");
      } else {
        const p = await requestPushPermission();
        onPerm(p);
        if (p !== "granted") return;
        const key = config.data?.public_key ?? (await apiGet<PushConfig>("/push/config")).public_key;
        const sub = await createServerSubscription(key);
        const body: PushSubscriptionIn = { endpoint: sub.endpoint ?? "", keys: { p256dh: sub.keys?.p256dh ?? "", auth: sub.keys?.auth ?? "" } };
        await send<PushConfig>("POST", "/push/subscribe", body);
        setOn(true);
        toast.success("Gotowe — powiadomienia przyjdą także przy zamkniętej aplikacji");
      }
      void queryClient.invalidateQueries({ queryKey: ["push-config"] });
    } catch (e) {
      if (!on) void dropServerSubscription(); // never leave a half-registered device behind
      if (e instanceof ApiError) notifyError(e);
      else toast.error("Przeglądarka nie pozwoliła włączyć powiadomień", { description: "Sprawdź uprawnienia strony i nie używaj trybu prywatnego." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-2xl bg-black/35 p-3" data-testid="settings-server-push">
      <p className="text-sm font-semibold">Gdy 4Staff jest zamknięty</p>
      <p className="text-xs text-zinc-500" data-testid="settings-server-push-status">
        {!supported ? "Ta przeglądarka tego nie obsługuje. Na iPhonie dodaj 4Staff do ekranu głównego (iOS 16.4+) i otwórz go stamtąd."
          : on ? `Włączone na tym urządzeniu (urządzeń na koncie: ${config.data?.devices ?? "…"}). Przypomnienia o zmianach przyjdą nawet przy zamkniętej aplikacji.`
          : "Wyłączone na tym urządzeniu — powiadomienia działają tylko przy otwartej aplikacji."}
      </p>
      {supported && on !== null && (
        <Button variant={on ? "outline" : "secondary"} className="w-full" disabled={busy || !online} onClick={() => void toggle()} data-testid="settings-server-push-toggle">
          {busy && <Loader2 className="size-4 animate-spin" />} {on ? "Wyłącz na tym urządzeniu" : "Włącz przy zamkniętej aplikacji"}
        </Button>
      )}
      <Button variant="ghost" size="sm" disabled={test.isPending || !online}
        onClick={() => (on ? test.mutate(undefined) : void sendBrowserPush("4Staff", "Testowe powiadomienie działa ✅", "4staff-test"))} data-testid="settings-push-test">
        Wyślij testowe powiadomienie
      </Button>
    </div>
  );
}

export default function SettingsPage() {
  const online = useOnline();
  const { signOut } = useClerk();
  const status = useGirStatus();
  const settings = useSettings();
  const [draft, setDraft] = useState<Settings | null>(null);
  const [perm, setPerm] = useState(pushPermission());
  useEffect(() => { if (settings.data) setDraft(settings.data); }, [settings.data]);
  const save = useApiMutation((s: Settings) => send<Settings>("PUT", "/settings", s), { success: () => "Zapisano ustawienia", invalidate: [["settings"]] });
  const disconnect = useApiMutation(() => send<GirStatus>("DELETE", "/gir/connect"), { success: () => (status.data?.demo ? "Zakończono Tryb Demo" : "Odłączono GIR Staff — PIN usunięty") });

  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => void settings.refetch()} testId="settings-error" />;
  if (!draft || status.isPending) return <LoadingList rows={3} testId="settings-loading" />;
  const today = status.data?.today ?? "2026-01-01";
  const monthKey = today.slice(0, 7);
  const bonus = draft.bonuses[monthKey] ?? {};
  const features = { ...DEFAULT_FEATURES, ...draft.features };
  const set = (patch: Partial<Settings>) => setDraft({ ...draft, ...patch });
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings.data);
  const showXmasEgg = isDecemberNow();

  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-bold tracking-tight" data-testid="page-title">Ustawienia</h1>

      <section className="ios-card space-y-4 rounded-3xl p-4">
        <h2 className="font-bold">Wypłata</h2>
        <div className="space-y-1.5"><Label htmlFor="rate">Stawka godzinowa (zł brutto/h)</Label>
          <Input id="rate" type="number" step="0.01" min={0} value={draft.hourly_rate} onChange={(e) => set({ hourly_rate: Number(e.target.value) || 0 })} className="h-11 bg-black/40" data-testid="settings-rate-input" /></div>
        {features.bonusesAndGroszki && (
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="bonus">Premia {POLISH_MONTHS[Number(monthKey.slice(5)) - 1]} (zł)</Label>
              <Input id="bonus" type="number" min={0} value={bonus.bonusZl ?? 0} onChange={(e) => set({ bonuses: { ...draft.bonuses, [monthKey]: { ...bonus, bonusZl: Number(e.target.value) || 0 } } })} className="h-11 bg-black/40" data-testid="settings-bonus-input" /></div>
            <div className="space-y-1.5"><Label htmlFor="groszki">Groszki (szt. × 10 zł)</Label>
              <Input id="groszki" type="number" min={0} value={bonus.groszki ?? 0} onChange={(e) => set({ bonuses: { ...draft.bonuses, [monthKey]: { ...bonus, groszki: Math.floor(Number(e.target.value) || 0) } } })} className="h-11 bg-black/40" data-testid="settings-groszki-input" /></div>
          </div>
        )}
        {features.medicoverOption && (
          <div className="space-y-2">
            <label className="flex items-center justify-between text-sm">Medicover (potrącenie z wypłaty)
              <Checkbox checked={draft.medicover_active} onCheckedChange={(v) => set({ medicover_active: !!v })} data-testid="settings-medicover-toggle" /></label>
            {draft.medicover_active && (
              <div className="flex gap-2">
                {(Object.keys(MEDICOVER_PACKAGES) as Settings["medicover_pkg"][]).map((k) => (
                  <button key={k} type="button" onClick={() => set({ medicover_pkg: k })} data-testid={`settings-medicover-${k}`}
                    className={cn("flex-1 rounded-xl border px-3 py-2 text-sm font-semibold transition-colors duration-150", draft.medicover_pkg === k ? "border-accent-app bg-accent-soft" : "border-white/10 bg-black/40")}>
                    {MEDICOVER_PACKAGES[k].label} · {MEDICOVER_PACKAGES[k].price} zł
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      <section className="ios-card space-y-3 rounded-3xl p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">Kolor akcentu</h2>
          {showXmasEgg && (
            <button
              type="button"
              onClick={() => {
                const next = !getChristmasLightsEnabled();
                localStorage.setItem(XMAS_LIGHTS_STORAGE_KEY, next ? "1" : "0");
                window.dispatchEvent(new Event(XMAS_LIGHTS_EVENT));
                toast(next ? "🎄 Włączono lampki świąteczne!" : "❄️ Wyłączono lampki świąteczne");
              }}
              aria-label="Lampki świąteczne"
              className="rounded-lg p-1 text-sm opacity-35 transition-all duration-200 hover:scale-110 hover:opacity-100 active:scale-95"
            >
              🎄
            </button>
          )}
        </div>
        <AccentColorWheel value={draft.accent_color} onChange={(hex) => set({ accent_color: hex })} />
      </section>

      <section className="ios-card space-y-3 rounded-3xl p-4" data-testid="settings-notifications">
        <h2 className="flex items-center gap-2 font-bold"><Bell className="size-4" /> Powiadomienia</h2>
        <p className="text-xs text-zinc-500" data-testid="settings-push-permission">
          {perm === "granted" ? "Włączone w tej przeglądarce."
            : perm === "denied" ? "Zablokowane w przeglądarce — odblokuj je w ustawieniach strony."
            : perm === "unsupported" ? "Ta przeglądarka nie obsługuje powiadomień. Na iPhonie dodaj 4Staff do ekranu głównego."
            : "Powiadomienia są wyłączone."}
        </p>
        {perm === "default" && (
          <Button variant="secondary" className="w-full" onClick={() => void requestPushPermission().then(setPerm)} data-testid="settings-push-enable">Włącz powiadomienia</Button>
        )}
        {([
          ["push_shift_reminder", "Przypomnienie przed zmianą"],
          ["push_schedule_diff", "Zmiany w grafiku"],
          ["push_dispo_reminder", "Przypomnienie o wrzuceniu dyspo (nd 23:59)"],
        ] as const).map(([k, label]) => (
          <label key={k} className="flex items-center justify-between text-sm">{label}
            <Checkbox checked={!!draft[k]} onCheckedChange={(v) => set({ [k]: !!v })} data-testid={`settings-${k.replaceAll("_", "-")}`} /></label>
        ))}
        {draft.push_shift_reminder && (
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>Ile wcześniej</span>
            <select value={draft.push_reminder_minutes} onChange={(e) => set({ push_reminder_minutes: Number(e.target.value) })}
              className="h-9 rounded-lg border border-white/10 bg-black/40 px-2 text-sm" data-testid="settings-reminder-minutes">
              {[15, 30, 60, 120, 180].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h`}</option>)}
            </select>
          </div>
        )}
        {perm === "granted" && <ServerPush onPerm={setPerm} />}
        {perm === "default" && serverPushSupported() && <p className="text-[11px] text-zinc-500">Po włączeniu możesz też dostawać je przy zamkniętej aplikacji.</p>}
      </section>

      <section className="ios-card space-y-3 rounded-3xl p-4" data-testid="settings-features">
        <h2 className="font-bold">Opcje aplikacji</h2>
        {FEATURE_OPTIONS.map((o) => (
          <label key={o.key} className="flex items-start justify-between gap-3">
            <span><span className="block text-sm font-medium">{o.title}</span><span className="text-xs text-zinc-500">{o.desc}</span></span>
            <Checkbox checked={!!features[o.key]} onCheckedChange={(v) => set({ features: { ...draft.features, [o.key]: !!v } })} data-testid={`settings-feature-${o.key}`} />
          </label>
        ))}
      </section>

      <Button className="h-11 w-full rounded-xl" disabled={!dirty || save.isPending || !online} onClick={() => save.mutate(draft)} data-testid="settings-save-button">
        {save.isPending && <Loader2 className="size-4 animate-spin" />} Zapisz ustawienia
      </Button>

      <section className="ios-card space-y-3 rounded-3xl p-4">
        <h2 className="font-bold">Konto</h2>
        <p className="text-sm text-zinc-400" data-testid="settings-gir-account">GIR Staff: {status.data?.demo ? "Tryb Demo" : status.data?.connected ? `${status.data.email}${status.data.employee_name ? ` (${status.data.employee_name})` : ""}` : "niepołączony"}</p>
        {status.data?.connected && (
          <Button variant="outline" className="w-full" disabled={!online || disconnect.isPending} onClick={() => disconnect.mutate(undefined)} data-testid="settings-gir-disconnect"><Unlink className="size-4" /> {status.data.demo ? "Wyjdź z Trybu Demo" : "Odłącz GIR Staff"}</Button>
        )}
        <Button variant="destructive" className="w-full" onClick={() => { queryClient.clear(); void signOut(); }} data-testid="settings-logout-button"><LogOut className="size-4" /> Wyloguj z 4Staff</Button>
      </section>
    </div>
  );
}