import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarSync, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import ConnectGir from "@/components/ConnectGir";
import EarningsChart from "@/components/EarningsChart";
import MonthView from "@/components/MonthView";
import { ErrorState, LoadingList } from "@/components/States";
import { useApiMutation, useGirData, useGirStatus, useSettings } from "@/hooks/useMe";
import { useOnline } from "@/hooks/useOnline";
import { apiGet, send } from "@/lib/api";
import { fmtDateShort, fmtSyncClock } from "@/lib/format";
import type { Favorites, Friend, LiveState, ShiftNote } from "@/lib/types";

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

  if (status.isError) return <ErrorState error={status.error} onRetry={() => void status.refetch()} testId="gir-status-error" />;
  if (status.isPending) return <LoadingList rows={3} testId="gir-status-loading" />;
  if (!connected) return <ConnectGir />;

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight" data-testid="page-title">Godziny</h1>
          <p className="text-xs text-zinc-500" data-testid="hours-last-sync">
            {status.data.demo ? <span className="mr-1 rounded-full bg-ios-orange/15 px-2 py-0.5 font-semibold text-ios-orange" data-testid="demo-badge">Tryb Demo</span> : null}
            Ostatnia synchronizacja: {fmtSyncClock(data.data?.fetched_at ?? "")}
          </p>
        </div>
        <Button variant="secondary" size="sm" className="rounded-full" disabled={!online || data.isFetching}
          onClick={() => void qc.invalidateQueries({ queryKey: ["gir-data"] })} data-testid="hours-refresh-button">
          <RefreshCw className={data.isFetching ? "size-3.5 animate-spin" : "size-3.5"} /> Odśwież
        </Button>
      </div>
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
