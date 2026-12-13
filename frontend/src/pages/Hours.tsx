import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, CalendarSync, Check, Pencil, RefreshCw, Trophy, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import ConnectGir from "@/components/ConnectGir";
import EarningsChart from "@/components/EarningsChart";
import MonthView from "@/components/MonthView";
import { ErrorState, LoadingList } from "@/components/States";
import { useApiMutation, useGirData, useGirStatus, useSettings } from "@/hooks/useMe";
import { useOnline } from "@/hooks/useOnline";
import { apiGet, send } from "@/lib/api";
import { fmtDateShort, fmtSyncClock } from "@/lib/format";
import type { Favorites, Friend, LiveState, ShiftNote } from "@/lib/types";

type BannerState = { text: string; can_edit: boolean; updated_at: string };

type BroadcastNotification = {
  id: string;
  title: string;
  message: string;
  tag: string;
  createdAt: string;
};

export default function Hours() {
  const online = useOnline();
  const qc = useQueryClient();
  const status = useGirStatus();
  const connected = !!status.data?.connected;
  const data = useGirData(connected);
  const settings = useSettings();
  const dismiss = useApiMutation(() => send<{ dismissed: boolean }>("POST", "/gir/schedule-diffs/dismiss"), { invalidate: [["gir-data"]] });
  const notes = useQuery({ queryKey: ["notes"], queryFn: () => apiGet<ShiftNote[]>("/notes"), enabled: connected });
  const live = useQuery({ queryKey: ["live"], queryFn: () => apiGet<LiveState>("/live"), enabled: connected });
  const favEnabled = settings.features.favoriteColleagues !== false;
  const favorites = useQuery({ queryKey: ["favorites"], queryFn: () => apiGet<Favorites>("/favorites"), enabled: connected && favEnabled });
  const friends = useQuery({ queryKey: ["friends"], queryFn: () => apiGet<Friend[]>("/friends"), enabled: connected });

  const adminNotifs = useQuery({
    queryKey: ["user-notifications"],
    queryFn: () => apiGet<BroadcastNotification[]>("/notifications"),
    enabled: connected,
    refetchInterval: 60_000,
  });
  const dismissNotif = useApiMutation(
    (id: string) => send<{ dismissed: boolean }>("POST", `/notifications/${id}/dismiss`),
    { invalidate: [["user-notifications"]] },
  );
  const dismissAllNotifs = useApiMutation(
    () => send<{ dismissed: boolean }>("POST", "/notifications/dismiss-all"),
    { invalidate: [["user-notifications"]] },
  );

  const banner = useQuery({ queryKey: ["live-banner"], queryFn: () => apiGet<BannerState>("/live/banner"), enabled: connected });
  const [editingBanner, setEditingBanner] = useState(false);
  const [bannerDraft, setBannerDraft] = useState("");
  const saveBanner = useApiMutation(
    (text: string) => send<BannerState>("PUT", "/live/banner", { text }),
    {
      success: (res) => (res.text ? "Zapisano kafelek" : "Wyczyszczono kafelek"),
      invalidate: [["live-banner"]],
    },
  );

  if (status.isError) return <ErrorState error={status.error} onRetry={() => void status.refetch()} testId="gir-status-error" />;
  if (status.isPending) return <LoadingList rows={3} testId="gir-status-loading" />;
  if (!connected) return <ConnectGir />;

  const bannerText = banner.data?.text?.trim() ?? "";
  const canEditBanner = !!banner.data?.can_edit;
  const showBanner = !!bannerText || canEditBanner;
  const activeNotifs = adminNotifs.data ?? [];

  const startEditBanner = () => {
    setBannerDraft(bannerText);
    setEditingBanner(true);
  };

  const commitBanner = () => {
    saveBanner.mutate(bannerDraft, { onSuccess: () => setEditingBanner(false) });
  };

  return (
    <div>
      {showBanner && (
        <section
          className="mb-4 rounded-3xl border border-amber-400/45 bg-amber-400/15 px-4 py-3 text-amber-100 shadow-[0_0_20px_rgba(251,191,36,0.08)]"
          data-testid="global-yellow-banner"
        >
          {editingBanner ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Input
                  value={bannerDraft}
                  onChange={(e) => setBannerDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitBanner();
                    if (e.key === "Escape") setEditingBanner(false);
                  }}
                  placeholder="Wpisz treść (zostaw puste, aby ukryć przed ekipą)..."
                  maxLength={280}
                  autoFocus
                  className="h-9 border-amber-400/40 bg-black/45 text-sm text-amber-50 placeholder:text-amber-200/40"
                />
                <Button
                  size="icon-sm"
                  className="shrink-0 rounded-xl bg-amber-400 text-black hover:bg-amber-300"
                  disabled={saveBanner.isPending || !online}
                  onClick={commitBanner}
                  aria-label="Zapisz"
                >
                  <Check className="size-4" />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="shrink-0 rounded-xl text-amber-200 hover:bg-amber-400/20"
                  onClick={() => setEditingBanner(false)}
                  aria-label="Anuluj"
                >
                  <X className="size-4" />
                </Button>
              </div>
              {bannerText && (
                <button
                  type="button"
                  disabled={saveBanner.isPending || !online}
                  onClick={() => saveBanner.mutate("", { onSuccess: () => setEditingBanner(false) })}
                  className="text-[11px] font-medium text-amber-300/80 underline-offset-2 hover:underline"
                >
                  Wyczyść i ukryj przed ekipą
                </button>
              )}
            </div>
          ) : bannerText ? (
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex min-w-0 items-start gap-2.5">
                <Trophy className="mt-0.5 size-4 shrink-0 text-amber-300" />
                <p className="text-sm leading-snug font-semibold break-words whitespace-pre-wrap text-amber-50">
                  {bannerText}
                </p>
              </div>
              {canEditBanner && (
                <button
                  type="button"
                  onClick={startEditBanner}
                  aria-label="Edytuj żółty kafelek"
                  className="shrink-0 rounded-xl p-1.5 text-amber-300/80 transition-colors hover:bg-amber-400/20 hover:text-amber-100"
                >
                  <Pencil className="size-3.5" />
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={startEditBanner}
              className="flex w-full items-center justify-between gap-2 text-left text-xs font-semibold text-amber-300/85 hover:text-amber-100"
            >
              <span className="flex items-center gap-2">
                <Trophy className="size-4 text-amber-300" />
                Dodaj wyróżnienie / ogłoszenie dla ekipy…
              </span>
              <Pencil className="size-3.5 shrink-0" />
            </button>
          )}
        </section>
      )}

      <div className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight" data-testid="page-title">Godziny</h1>
          <p className="text-xs text-zinc-500" data-testid="hours-last-sync">
            {status.data.demo ? <span className="mr-1 rounded-full bg-ios-orange/15 px-2 py-0.5 font-semibold text-ios-orange" data-testid="demo-badge">Tryb Demo</span> : null}
            Ostatnia synchronizacja: {fmtSyncClock(data.data?.fetched_at ?? "")}
          </p>
        </div>
        <Button variant="secondary" size="sm" className="rounded-full" disabled={!online || data.isFetching}
          onClick={() => {
            void qc.invalidateQueries({ queryKey: ["gir-data"] });
            void qc.invalidateQueries({ queryKey: ["user-notifications"] });
          }} data-testid="hours-refresh-button">
          <RefreshCw className={data.isFetching ? "size-3.5 animate-spin" : "size-3.5"} /> Odśwież
        </Button>
      </div>

      {!!activeNotifs.length && (
        <section className="mb-4 rounded-3xl border border-accent-app/40 bg-accent-soft p-4" data-testid="admin-broadcast-banner">
          <div className="mb-2 flex items-center justify-between">
            <p className="flex items-center gap-2 text-sm font-bold">
              <BellRing className="size-4 text-accent-app" />
              {activeNotifs.length === 1 ? activeNotifs[0].title : `Ogłoszenia dla ekipy (${activeNotifs.length})`}
            </p>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Ukryj powiadomienia"
              disabled={dismissAllNotifs.isPending || dismissNotif.isPending || !online}
              onClick={() => {
                if (activeNotifs.length === 1) dismissNotif.mutate(activeNotifs[0].id);
                else dismissAllNotifs.mutate(undefined);
              }}
              data-testid="admin-broadcast-dismiss"
            >
              <X className="size-4" />
            </Button>
          </div>
          <ul className="space-y-2.5">
            {activeNotifs.map((n) => {
              const tagLower = (n.tag || "info").toLowerCase();
              const badgeCls =
                tagLower === "pilne"
                  ? "bg-ios-red/20 text-ios-red"
                  : tagLower === "zmiany"
                    ? "bg-ios-green/20 text-ios-green"
                    : "bg-ios-orange/20 text-ios-orange";
              return (
                <li key={n.id} className="flex items-start justify-between gap-2 text-sm">
                  <div className="flex min-w-0 items-start gap-2">
                    <span className={`mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${badgeCls}`}>
                      {tagLower}
                    </span>
                    <div className="min-w-0">
                      {activeNotifs.length > 1 && <p className="font-semibold text-white">{n.title}</p>}
                      <p className="whitespace-pre-line text-zinc-200">{n.message}</p>
                    </div>
                  </div>
                  {activeNotifs.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Ukryj: ${n.title}`}
                      disabled={dismissNotif.isPending || !online}
                      onClick={() => dismissNotif.mutate(n.id)}
                      className="shrink-0 rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {!!data.data?.schedule_diffs.length && (
        <section className="mb-4 rounded-3xl border border-accent-app/40 bg-accent-soft p-4" data-testid="schedule-diff-banner">
          <div className="mb-2 flex items-center justify-between">
            <p className="flex items-center gap-2 text-sm font-bold"><CalendarSync className="size-4 text-accent-app" /> Zmiany w grafiku ({data.data.schedule_diffs.length})</p>
            <Button variant="ghost" size="icon-sm" aria-label="Ukryj zmiany" disabled={dismiss.isPending || !online} onClick={() => dismiss.mutate(undefined)} data-testid="schedule-diff-dismiss"><X className="size-4" /></Button>
          </div>
          <ul className="space-y-1.5" data-testid="schedule-diff-list">
            {data.data.schedule_diffs.map((d) => (
              <li key={d.date} className="flex items-center gap-2 text-sm" data-testid={`schedule-diff-${d.date}`}>
                <span className={d.type === "added" ? "rounded-full bg-ios-green/20 px-2 py-0.5 text-[10px] font-bold text-ios-green uppercase" : d.type === "removed" ? "rounded-full bg-ios-red/20 px-2 py-0.5 text-[10px] font-bold text-ios-red uppercase" : "rounded-full bg-ios-orange/20 px-2 py-0.5 text-[10px] font-bold text-ios-orange uppercase"}>
                  {d.type === "added" ? "nowa" : d.type === "removed" ? "usunięta" : "zmiana"}
                </span>
                <span className="font-semibold">{fmtDateShort(d.date)}</span>
                <span className="text-zinc-300">{d.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {data.isError ? (
        <ErrorState error={data.error} onRetry={() => void data.refetch()} testId="hours-error" />
      ) : data.isPending ? (
        <LoadingList rows={4} testId="hours-loading" />
      ) : (
        <>
        <MonthView
          attendance={data.data.attendance}
          shiftDays={data.data.shift_days}
          rate={settings.data?.hourly_rate ?? 31.4}
          today={status.data.today}
          settings={settings.data}
          hidePay={settings.features.hidePayAmounts}
          liveCard={settings.features.liveShiftCard}
          copyText={settings.features.copyScheduleText}
          canSeeColleagues
          notes={notes.data ?? []}
          ownerName={data.data.employee_name || status.data.email}
          selfId={status.data.employee_id}
          live={live.data}
          favorites={favEnabled ? favorites.data?.ids ?? [] : undefined}
          overlapPeople={(friends.data ?? []).filter((f) => f.available)}
        />
        <EarningsChart today={status.data.today} rate={settings.data?.hourly_rate ?? 31.4} settings={settings.data} hidePay={!!settings.features.hidePayAmounts} />
        </>
      )}
    </div>
  );
}
