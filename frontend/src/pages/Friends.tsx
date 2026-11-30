import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Copy, Loader2, RefreshCw, Send, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import MonthView from "@/components/MonthView";
import FriendsCompare from "@/components/FriendsCompare";
import { EmptyState, ErrorState, LoadingList } from "@/components/States";
import { useApiMutation, useGirData, useGirStatus } from "@/hooks/useMe";
import { useOnline } from "@/hooks/useOnline";
import { apiGet, send } from "@/lib/api";
import { fmtDateShort, fmtSyncClock, hhmm, initials } from "@/lib/format";
import type { ChatIn, ChatMessage, Friend, FriendAdd, ShareProfile, ShareUpdate } from "@/lib/types";
import { cn } from "@/lib/utils";

const SHARE_CACHE_KEY = "4staff_share_v1";
const FRIENDS_CACHE_KEY = "4staff_friends_v1";

function readCache<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function writeCache<T>(key: string, val: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignorujemy limit pamięci przeglądarki
  }
}

const nextShift = (f: Friend, today: string) =>
  f.shift_days.flatMap((d) => d.Shifts.map((s) => s)).filter((s) => s.StartDate.slice(0, 10) >= today).sort((a, b) => a.StartDate.localeCompare(b.StartDate))[0];

function ShareCard() {
  const online = useOnline();
  const share = useQuery({
    queryKey: ["share"],
    queryFn: async () => {
      const res = await apiGet<ShareProfile>("/share");
      writeCache(SHARE_CACHE_KEY, res);
      return res;
    },
    initialData: () => readCache<ShareProfile>(SHARE_CACHE_KEY),
    initialDataUpdatedAt: 0,
  });
  const update = useApiMutation((b: ShareUpdate) => send<ShareProfile>("PUT", "/share", b), {
    success: (d) => {
      writeCache(SHARE_CACHE_KEY, d);
      return d.enabled ? "Udostępnianie grafiku włączone" : "Udostępnianie wyłączone";
    },
    invalidate: [["share"], ["gir-data"]],
  });
  const regen = useApiMutation(() => send<ShareProfile>("POST", "/share/regenerate"), {
    success: (d) => {
      writeCache(SHARE_CACHE_KEY, d);
      return `Nowy kod: ${d.code}`;
    },
    invalidate: [["share"]],
  });
  if (share.isError && !share.data) return <ErrorState error={share.error} onRetry={() => void share.refetch()} testId="share-error" />;
  if (share.isPending && !share.data) {
    return (
      <section className="ios-card flex min-h-[178px] flex-col justify-center rounded-3xl p-4" data-testid="share-loading">
        <LoadingList rows={2} />
      </section>
    );
  }
  const s = share.data!;
  const set = (patch: Partial<ShareUpdate>) =>
    update.mutate({
      enabled: s.enabled,
      share_pay: s.share_pay,
      share_hours: s.share_hours,
      share_notes: !!s.share_notes,
      ...patch,
    });
  return (
    <section className="ios-card min-h-[178px] space-y-3 rounded-3xl p-4" data-testid="share-card">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">Mój kod</p>
          <p className="font-mono text-2xl font-bold tracking-wider text-accent-app" data-testid="share-code">{s.code}</p>
          <p className="text-[11px] text-zinc-500" data-testid="share-last-sync">Sync: {fmtSyncClock(s.last_sync)}</p>
        </div>
        <div className="flex gap-1">
          <Button variant="ghost" size="icon" aria-label="Kopiuj kod" onClick={() => { void navigator.clipboard?.writeText(s.code); toast.success("Skopiowano kod"); }} data-testid="share-copy-button"><Copy className="size-4" /></Button>
          <Button variant="ghost" size="icon" aria-label="Nowy kod" disabled={!online || regen.isPending} onClick={() => regen.mutate(undefined)} data-testid="share-regenerate-button"><RefreshCw className="size-4" /></Button>
        </div>
      </div>
      {([
        ["enabled", "Udostępniaj mój grafik znajomym"],
        ["share_hours", "Pokazuj przepracowane godziny"],
        ["share_pay", "Pokazuj stawkę i zarobki"],
        ["share_notes", "Pokazuj moje notatki i Shift Bingo"],
      ] as const).map(([k, label]) => (
        <label key={k} className="flex items-center justify-between gap-3 text-sm">
          {label}
          <Checkbox checked={!!s[k]} disabled={!online || update.isPending || (k !== "enabled" && !s.enabled)} onCheckedChange={(v) => set({ [k]: !!v })} data-testid={`share-toggle-${k}`} />
        </label>
      ))}
    </section>
  );
}

function Chat() {
  const online = useOnline();
  const [channel, setChannel] = useState<ChatIn["channel"]>("team");
  const [text, setText] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const chat = useQuery({ queryKey: ["chat", channel], queryFn: () => apiGet<ChatMessage[]>(`/chat?channel=${channel}`), refetchInterval: 10_000 });
  const post = useApiMutation((b: ChatIn) => send<ChatMessage>("POST", "/chat", b), { invalidate: [["chat"]], onDone: () => setText("") });
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [chat.data?.length]);
  return (
    <section className="ios-card rounded-3xl p-4" data-testid="chat-card">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-bold">Czat ekipy</h2>
        <div className="flex rounded-full bg-black/40 p-1">
          {(["team", "friends"] as const).map((c) => (
            <button key={c} onClick={() => setChannel(c)} data-testid={`chat-filter-${c}`}
              className={cn("rounded-full px-3 py-1 text-xs font-semibold transition-colors duration-150", channel === c ? "bg-accent-app text-white" : "text-zinc-400")}>
              {c === "team" ? "Wszyscy" : "Znajomi"}
            </button>
          ))}
        </div>
      </div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        <button type="button" disabled={post.isPending || !online} onClick={() => post.mutate({ channel, text: "Zwalniam się" })} data-testid="chat-quick-zwalniam"
          className="rounded-full border border-white/[0.08] bg-white/[0.06] px-3 py-1 text-[11px] font-semibold text-zinc-200 transition-[background-color,transform] duration-150 hover:bg-white/[0.12] active:scale-95">🏃 Zwalniam się</button>
      </div>
      <div className="max-h-80 space-y-2 overflow-y-auto pr-1" data-testid="chat-messages">
        {chat.isError ? <ErrorState error={chat.error} testId="chat-error" /> : chat.isPending ? <LoadingList rows={2} testId="chat-loading" />
          : !chat.data.length ? <p className="py-6 text-center text-xs text-zinc-500" data-testid="chat-empty">Brak wiadomości — napisz pierwszą.</p>
          : chat.data.map((m) => (
            <div key={m.id} className={cn("flex", m.mine && "justify-end")} data-testid={`chat-message-${m.id}`}>
              <div className={cn("max-w-[80%] rounded-2xl px-3 py-2 text-sm", m.mine ? "bg-accent-app text-white" : "bg-black/50")}>
                {!m.mine && <p className="text-[11px] font-semibold text-accent-app">{m.sender_name}</p>}
                <p className="break-words whitespace-pre-wrap">{m.text}</p>
                <p className={cn("mt-0.5 text-[10px]", m.mine ? "text-white/70" : "text-zinc-500")}>{fmtSyncClock(m.created_at)}</p>
              </div>
            </div>
          ))}
        <div ref={endRef} />
      </div>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !post.isPending && online) post.mutate({ channel, text: text.trim() }); }}>
        <Input value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder={online ? "Napisz wiadomość…" : "Offline — wysyłanie zablokowane"} className="h-10 bg-black/40" data-testid="chat-input" />
        <Button type="submit" size="icon" className="size-10 rounded-xl" disabled={!text.trim() || post.isPending || !online} aria-label="Wyślij" data-testid="chat-send-button">
          {post.isPending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
        </Button>
      </form>
    </section>
  );
}

export default function Friends() {
  const online = useOnline();
  const status = useGirStatus();
  const today = status.data?.today ?? "";
  const mine = useGirData(!!status.data?.connected);
  const [code, setCode] = useState("");
  const friends = useQuery({
    queryKey: ["friends"],
    queryFn: async () => {
      const res = await apiGet<Friend[]>("/friends");
      writeCache(FRIENDS_CACHE_KEY, res);
      return res;
    },
    initialData: () => readCache<Friend[]>(FRIENDS_CACHE_KEY),
    initialDataUpdatedAt: 0,
  });
  const add = useApiMutation((b: FriendAdd) => send<Friend>("POST", "/friends", b), { success: (f) => `Dodano znajomego: ${f.name}`, invalidate: [["friends"], ["chat"]], onDone: () => setCode("") });
  const remove = useApiMutation((c: string) => send<{ code: string }>("DELETE", `/friends/${c}`), { success: (d) => `Usunięto ${d.code}`, invalidate: [["friends"], ["chat"]] });

  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-bold tracking-tight" data-testid="page-title">Znajomi</h1>
      <ShareCard />
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim() && !add.isPending && online) add.mutate({ code: code.trim().toUpperCase() }); }}>
        <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Kod znajomego, np. JAGODA-5210" className="h-11 bg-ios-card font-mono" data-testid="friend-code-input" />
        <Button type="submit" className="h-11 rounded-xl" disabled={!code.trim() || add.isPending || !online} data-testid="friend-add-button"><UserPlus className="size-4" /> Dodaj</Button>
      </form>
      {friends.isError && !friends.data ? <ErrorState error={friends.error} onRetry={() => void friends.refetch()} testId="friends-error" />
        : friends.isPending && !friends.data ? <LoadingList rows={2} testId="friends-loading" />
        : !friends.data.length ? <EmptyState title="Brak znajomych" text="Dodaj kod znajomego, żeby widzieć jego grafik." testId="friends-empty" />
        : (
          <ul className="space-y-2" data-testid="friends-list">
            {friends.data.map((f) => {
              const n = f.available ? nextShift(f, today) : undefined;
              return (
                <li key={f.code} className="ios-card flex items-center gap-3 rounded-2xl p-3.5" data-testid={`friend-${f.code}`}>
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-bold text-accent-app">{initials(f.name)}</span>
                  <Link to={`/ekipa/${f.code}`} className="min-w-0 flex-1" data-testid={`friend-open-${f.code}`}>
                    <p className="break-words font-semibold">{f.name}</p>
                    <p className="text-xs text-zinc-400">{!f.available ? "Udostępnianie wyłączone" : n ? `Następna: ${fmtDateShort(n.StartDate.slice(0, 10))} ${hhmm(n.StartDate)}–${hhmm(n.EndDate)}` : "Brak zaplanowanych zmian"}</p>
                  </Link>
                  <Button variant="ghost" size="icon" aria-label={`Usuń ${f.name}`} disabled={!online || remove.isPending} onClick={() => remove.mutate(f.code)} data-testid={`friend-remove-${f.code}`}><Trash2 className="size-4" /></Button>
                </li>
              );
            })}
          </ul>
        )}
      {today && friends.data && (
        <FriendsCompare today={today} myName={status.data?.employee_name ?? ""} myAttendance={mine.data?.attendance ?? []} myShiftDays={mine.data?.shift_days ?? []} friends={friends.data} />
      )}
      <Chat />
    </div>
  );
}

export function FriendSchedule() {
  const { code = "" } = useParams();
  const status = useGirStatus();
  const mine = useGirData(!!status.data?.connected);
  const friends = useQuery({
    queryKey: ["friends"],
    queryFn: async () => {
      const res = await apiGet<Friend[]>("/friends");
      writeCache(FRIENDS_CACHE_KEY, res);
      return res;
    },
    initialData: () => readCache<Friend[]>(FRIENDS_CACHE_KEY),
    initialDataUpdatedAt: 0,
  });
  const f = friends.data?.find((x) => x.code === code.toUpperCase());
  return (
    <div>
      <Link to="/ekipa" className="mb-3 inline-flex items-center gap-1 text-sm text-accent-app" data-testid="friend-back-link"><ArrowLeft className="size-4" /> Znajomi</Link>
      {friends.isError && !friends.data ? <ErrorState error={friends.error} onRetry={() => void friends.refetch()} testId="friend-error" />
        : (friends.isPending && !friends.data) || !status.data ? <LoadingList rows={3} testId="friend-loading" />
        : !f ? <EmptyState title="Nie ma takiego znajomego" testId="friend-missing" />
        : !f.available ? <EmptyState title={`${f.name} wyłączył(a) udostępnianie`} testId="friend-unavailable" />
        : (
          <>
            <h1 className="text-2xl font-bold" data-testid="friend-name">{f.name}</h1>
            <p className="mb-4 text-xs text-zinc-500">Aktualizacja: {fmtSyncClock(f.updated_at)}</p>
            <MonthView
              attendance={f.attendance}
              shiftDays={f.shift_days}
              rate={f.hourly_rate ?? 0}
              today={status.data.today}
              hidePay={!f.share_pay}
              hideHours={!f.share_hours}
              canSeeColleagues={true}
              colleaguesEndpoint={`/friends/${f.code}/colleagues`}
              notes={f.share_notes ? f.notes : undefined}
              readOnlyNotes={true}
              testPrefix="friend"
              overlapPeople={mine.data ? [{ code: "ME", name: "Tobą", attendance: mine.data.attendance, shift_days: mine.data.shift_days }] : undefined}
            />
          </>
        )}
    </div>
  );
}