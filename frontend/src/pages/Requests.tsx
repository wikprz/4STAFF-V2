import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Clock, Loader2, Send, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import ConnectGir from "@/components/ConnectGir";
import { EmptyState, ErrorState, LoadingList } from "@/components/States";
import { useApiMutation, useGirStatus } from "@/hooks/useMe";
import { useOnline } from "@/hooks/useOnline";
import { apiGet, send } from "@/lib/api";
import {
  buildTypeCode, dateKey, decodeTypeOfRequest, fmtRequestDate, newClientKey, POLISH_MONTHS, REQUEST_KIND_LABELS,
  REQUEST_TEMPLATES, requestStateMeta, ymd, type RequestKind,
} from "@/lib/format";
import { notifyError } from "@/lib/notify";
import type { GirShiftRequest, ShiftRequestsIn, ShiftRequestsOut } from "@/lib/types";
import { cn } from "@/lib/utils";

const KINDS = Object.keys(REQUEST_KIND_LABELS) as RequestKind[];

/**
 * Reguła GIR Staff:
 * W niedzielę o 23:59 zamyka się tydzień zaczynający się 8 dni później (poniedziałek za tydzień).
 * Zwraca pierwszy otwarty dzień (YYYY-MM-DD) oraz datę najbliższego niedzielnego deadline'u.
 */
function getDispoWindow(today: string): { firstOpenDay: string; deadlineDay: string; targetWeekEnd: string } {
  const [y, m, d] = today.split("-").map(Number);
  const base = new Date(Date.UTC(y!, m! - 1, d!));
  // 0 = niedziela, 1 = poniedziałek, ..., 6 = sobota
  const dow = base.getUTCDay();
  const daysUntilSunday = dow === 0 ? 0 : 7 - dow;

  const deadline = new Date(base);
  deadline.setUTCDate(base.getUTCDate() + daysUntilSunday);

  // Pierwszy otwarty dzień to poniedziałek 8 dni po najbliższej niedzieli (czyli +9 od niedzieli? Nie: nd + 8 dni = kolejny poniedziałek!)
  // Sprawdzenie: nd 29.11 + 8 dni = pon 7.12 -> chwila! W przykładzie: do nd 29.11 było na 8-14.12 (czyli nd + 9 dni = wtorek 8.12!)
  const firstOpen = new Date(deadline);
  firstOpen.setUTCDate(deadline.getUTCDate() + 9);

  const weekEnd = new Date(firstOpen);
  weekEnd.setUTCDate(firstOpen.getUTCDate() + 6);

  const toIso = (dt: Date) => dt.toISOString().slice(0, 10);
  return {
    firstOpenDay: toIso(firstOpen),
    deadlineDay: toIso(deadline),
    targetWeekEnd: toIso(weekEnd),
  };
}

export default function Requests() {
  const status = useGirStatus();
  if (status.isError) return <ErrorState error={status.error} onRetry={() => void status.refetch()} testId="gir-status-error" />;
  if (status.isPending) return <LoadingList rows={3} testId="gir-status-loading" />;
  if (!status.data.connected) return <ConnectGir />;
  return <RequestsInner today={status.data.today} />;
}

function RequestsInner({ today }: { today: string }) {
  const online = useOnline();
  const { firstOpenDay, deadlineDay, targetWeekEnd } = useMemo(() => getDispoWindow(today), [today]);

  // Otwieramy kalendarz od razu na miesiącu pierwszego odblokowanego dnia
  const [fy, fm] = firstOpenDay.split("-").map(Number);
  const [cal, setCal] = useState({ y: fy!, m: fm! - 1 });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [kind, setKind] = useState<RequestKind>("day_off");
  const [time, setTime] = useState("15:30");
  const [start, setStart] = useState("08:00");
  const [end, setEnd] = useState("16:00");
  const [reason, setReason] = useState("");
  const [clientKey, setClientKey] = useState(newClientKey);
  const [result, setResult] = useState<ShiftRequestsOut | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);

  const days = new Date(cal.y, cal.m + 1, 0).getDate();
  const offset = (new Date(cal.y, cal.m, 1).getDay() + 6) % 7;
  const from = ymd(cal.y, cal.m, 1);
  const to = ymd(cal.y, cal.m, days);
  const sent = useQuery({ queryKey: ["gir-requests", from], queryFn: () => apiGet<GirShiftRequest[]>(`/gir/requests?date_from=${from}&date_to=${to}`) });
  const sentByDate = useMemo(() => new Map((sent.data ?? []).map((r) => [dateKey(r.BusinessDate), r])), [sent.data]);

  const toggle = (k: string) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k); else n.add(k);
    return n;
  });
  const moveCal = (d: number) => {
    const t = new Date(cal.y, cal.m + d, 1);
    setCal({ y: t.getFullYear(), m: t.getMonth() });
  };

  const sendMut = useApiMutation((body: ShiftRequestsIn) => send<ShiftRequestsOut>("POST", "/gir/requests", body), {
    success: (d) => `Wysłano do GIR: ${d.ok_count}/${d.results.length}${d.error_count ? ` · błędy: ${d.error_count}` : ""}`,
    invalidate: [["gir-requests"]],
    onDone: (d) => {
      setResult(d);
      setSelected(new Set());
      setClientKey(newClientKey());
    },
  });
  const delMut = useApiMutation((day: string) => send<{ date: string }>("DELETE", `/gir/requests/${day}`), {
    success: (d) => `Usunięto wniosek z ${fmtRequestDate(d.date)}`,
    invalidate: [["gir-requests"]],
    onDone: () => setConfirmDel(null),
  });

  const submit = () => {
    let code: string;
    try {
      code = buildTypeCode(kind, time, start, end);
    } catch (e) {
      notifyError(e);
      return;
    }
    if (!selected.size || sendMut.isPending || !online) return;
    sendMut.mutate({ dates: [...selected].sort(), type_code: code, reason: reason.trim(), client_key: clientKey });
  };

  const fmtShort = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;

  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-bold tracking-tight" data-testid="page-title">Wnioski</h1>

      <div className="ios-card flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-xs text-zinc-300">
        <Clock className="size-4 shrink-0 text-accent-app" />
        <span>
          Najbliższy okres: <strong className="text-white">{fmtShort(firstOpenDay)}–{fmtShort(targetWeekEnd)}</strong> · czas do <strong className="text-white">nd {fmtShort(deadlineDay)}, 23:59</strong>
        </span>
      </div>

      <section className="ios-card rounded-3xl p-4" data-testid="request-calendar">
        <div className="mb-3 flex items-center justify-between">
          <Button variant="ghost" size="icon" onClick={() => moveCal(-1)} aria-label="Poprzedni miesiąc" data-testid="request-cal-prev"><ChevronLeft className="size-5" /></Button>
          <p className="font-bold" data-testid="request-cal-label">{POLISH_MONTHS[cal.m]} {cal.y}</p>
          <Button variant="ghost" size="icon" onClick={() => moveCal(1)} aria-label="Następny miesiąc" data-testid="request-cal-next"><ChevronRight className="size-5" /></Button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-zinc-500">
          {["Pon", "Wt", "Śr", "Czw", "Pt", "Sob", "Nd"].map((d) => <span key={d}>{d}</span>)}
          {Array.from({ length: offset }).map((_, i) => <span key={`e${i}`} />)}
          {Array.from({ length: days }, (_, i) => {
            const k = ymd(cal.y, cal.m, i + 1);
            const closed = k < firstOpenDay;
            const req = sentByDate.get(k);
            const blocked = closed || Boolean(req);
            return (
              <button
                key={k}
                type="button"
                disabled={blocked}
                onClick={() => toggle(k)}
                title={
                  closed
                    ? `Termin na ten dzień już minął (otwarte od ${fmtShort(firstOpenDay)})`
                    : req
                      ? "Wniosek na ten dzień został już wysłany"
                      : undefined
                }
                data-testid={`request-day-${k}`}
                className={cn(
                  "relative flex aspect-square items-center justify-center overflow-hidden rounded-xl text-sm font-semibold transition-colors duration-150",
                  blocked
                    ? "cursor-not-allowed bg-white/[0.02] text-zinc-600"
                    : selected.has(k)
                      ? "bg-accent-app text-white"
                      : "bg-black/40 text-zinc-200 hover:bg-white/10",
                )}
              >
                <span className={cn(blocked && "opacity-45")}>{i + 1}</span>
                {blocked && (
                  <X
                    className={cn(
                      "pointer-events-none absolute size-6 stroke-[1.75]",
                      req ? "text-zinc-500/55" : "text-red-500/40",
                    )}
                    aria-hidden="true"
                  />
                )}
                {req && (
                  <span
                    className={cn(
                      "absolute bottom-1 size-1.5 rounded-full",
                      req.State === 1 ? "bg-ios-green" : req.State === 2 ? "bg-ios-red" : "bg-ios-orange",
                    )}
                  />
                )}
              </button>
            );
          })}
        </div>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
          <span data-testid="request-selected-count">Wybrane dni: {selected.size}</span>
          <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
            <X className="size-3.5 text-red-500/60" /> Termin minął / wysłane
          </span>
        </div>
      </section>

      <section className="ios-card space-y-4 rounded-3xl p-4" data-testid="request-form">
        <div className="flex flex-wrap gap-2" data-testid="request-templates">
          {REQUEST_TEMPLATES.map((t) => (
            <button key={t.id} type="button" data-testid={`request-template-${t.id}`}
              onClick={() => { setKind(t.kind); if (t.time) setTime(t.time); if (t.start) setStart(t.start); if (t.end) setEnd(t.end); setReason(t.reason); }}
              className="rounded-full border border-white/10 bg-black/40 px-3 py-1.5 text-xs font-semibold text-zinc-300 transition-colors duration-150 hover:border-accent-app hover:text-white">
              {t.label}
            </button>
          ))}
        </div>
        <div className="space-y-1.5">
          <Label>Typ wniosku</Label>
          <Select value={kind} onValueChange={(v: string) => setKind(v as RequestKind)}>
            <SelectTrigger className="h-11 w-full bg-black/40" data-testid="request-kind-select"><SelectValue>{(v) => REQUEST_KIND_LABELS[v as RequestKind]}</SelectValue></SelectTrigger>
            <SelectContent>{KINDS.map((k) => <SelectItem key={k} value={k} data-testid={`request-kind-option-${k}`}>{REQUEST_KIND_LABELS[k]}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        {(kind === "not_before" || kind === "not_after") && (
          <div className="space-y-1.5"><Label htmlFor="rq-time">Godzina</Label>
            <Input id="rq-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} className="h-11 bg-black/40" data-testid="request-time-input" /></div>
        )}
        {kind === "working_period" && (
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="rq-s">Od</Label><Input id="rq-s" type="time" value={start} onChange={(e) => setStart(e.target.value)} className="h-11 bg-black/40" data-testid="request-start-input" /></div>
            <div className="space-y-1.5"><Label htmlFor="rq-e">Do</Label><Input id="rq-e" type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="h-11 bg-black/40" data-testid="request-end-input" /></div>
          </div>
        )}
        <div className="space-y-1.5"><Label htmlFor="rq-reason">Powód (opcjonalnie)</Label>
          <Textarea id="rq-reason" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className="bg-black/40" data-testid="request-reason-input" /></div>
        <Button className="h-11 w-full rounded-xl text-base" disabled={!selected.size || sendMut.isPending || !online} onClick={submit} data-testid="request-send-button">
          {sendMut.isPending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          {sendMut.isPending ? `Wysyłanie ${selected.size}…` : `Wyślij do GIR (${selected.size})`}
        </Button>
        {result && (
          <ul className="space-y-1.5" data-testid="request-send-results">
            {result.results.map((r) => (
              <li key={r.date} className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-black/45 px-3 py-2 text-sm">
                <span>{fmtRequestDate(r.date)}</span>
                <span className={cn("text-[11px] font-semibold", r.ok ? "text-ios-green" : "text-ios-red")}>{r.ok ? "Wysłano ✓" : `Błąd (${r.error})`}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold tracking-wider text-zinc-400 uppercase">Wysłane — {POLISH_MONTHS[cal.m]}</h2>
        {sent.isError ? <ErrorState error={sent.error} onRetry={() => void sent.refetch()} testId="sent-requests-error" />
          : sent.isPending ? <LoadingList rows={2} testId="sent-requests-loading" />
          : !sent.data.length ? <EmptyState title="Brak wniosków w tym miesiącu" testId="sent-requests-empty" />
          : (
            <ul className="space-y-2" data-testid="sent-requests-list">
              {[...sent.data].sort((a, b) => a.BusinessDate.localeCompare(b.BusinessDate)).map((r) => {
                const k = dateKey(r.BusinessDate);
                const meta = requestStateMeta(r.State);
                return (
                  <li key={k} className="ios-card flex items-center justify-between gap-3 rounded-2xl p-3.5" data-testid={`sent-request-${k}`}>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{fmtRequestDate(k)}</p>
                      <p className="text-xs text-zinc-300">{decodeTypeOfRequest(r.TypeOfRequest)}{r.ReasonRequest && <span className="text-zinc-500"> · {r.ReasonRequest}</span>}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={cn("rounded-full border px-2.5 py-0.5 text-[11px] font-semibold", meta.cls)}>{meta.label}</span>
                      {r.State === 0 && k >= firstOpenDay && (
                        <Button size="sm" variant={confirmDel === k ? "destructive" : "ghost"} disabled={delMut.isPending || !online}
                          onClick={() => (confirmDel === k ? delMut.mutate(k) : setConfirmDel(k))} data-testid={`sent-request-delete-${k}`}>
                          <Trash2 className="size-3.5" />{confirmDel === k && " Usuń?"}
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
      </section>
    </div>
  );
}