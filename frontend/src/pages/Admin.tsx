import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  BellRing,
  BookOpenCheck,
  Check,
  Clock,
  Copy,
  Grid2x2,
  Megaphone,
  Plus,
  Save,
  Send,
  ShieldAlert,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ErrorState, LoadingList } from "@/components/States";
import { useApiMutation, useGirStatus } from "@/hooks/useMe";
import { useOnline } from "@/hooks/useOnline";
import { apiGet, send } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";


export const ADMIN_EMAILS: string[] = [
  "wiktorprzeorek2@gmail.com",
];

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return ADMIN_EMAILS.map((e) => e.trim().toLowerCase()).includes(email.trim().toLowerCase());
}

export interface CustomChangelogItem {
  id: string;
  version: string;
  title: string;
  notes: string;
  createdAt: string;
  date?: string;
}

export interface AdminCrewShift {
  date: string;
  start: string;
  end: string;
  station: string;
  label: string;
}

export interface AdminCrewMember {
  user_id: string;
  name: string;
  email: string;
  code: string;
  available: boolean;
  shifts_count: number;
  total_hours: number;
  stations: string[];
  shifts: AdminCrewShift[];
}

export interface AdminBingoTile {
  id: string;
  index: number;
  text: string;
  completed: boolean;
  category: string;
}

export interface AdminBroadcastNotification {
  id: string;
  title: string;
  message: string;
  tag: string;
  createdAt: string;
}

export const ADMIN_CHANGELOG_STORAGE_KEY = "4staff_admin_changelog_v1";

type BannerState = { text: string; can_edit: boolean; updated_at: string };

function readCustomChangelog(): CustomChangelogItem[] {
  try {
    const raw = localStorage.getItem(ADMIN_CHANGELOG_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as CustomChangelogItem[]) : [];
  } catch {
    return [];
  }
}

function writeCustomChangelog(items: CustomChangelogItem[]): void {
  try {
    localStorage.setItem(ADMIN_CHANGELOG_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignorujemy błędy pamięci przeglądarki
  }
}

export default function AdminPage() {
  const online = useOnline();
  const status = useGirStatus();

  const [version, setVersion] = useState("2026.12.3");
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [selectedCrewUid, setSelectedCrewUid] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Stan Bingo
  const [bingoTiles, setBingoTiles] = useState<AdminBingoTile[]>([]);
  const [newBingoText, setNewBingoText] = useState("");
  const [newBingoCategory, setNewBingoCategory] = useState("ekipa");

  // Stan powiadomień
  const [notifTitle, setNotifTitle] = useState("");
  const [notifMessage, setNotifMessage] = useState("");
  const [notifTag, setNotifTag] = useState("zmiany");

  const email = status.data?.email;
  const allowed = isAdminEmail(email);

  const [bannerText, setBannerText] = useState("");
  const banner = useQuery({
    queryKey: ["live-banner"],
    queryFn: () => apiGet<BannerState>("/live/banner"),
    enabled: !!status.data?.connected,
  });

  const remoteChangelog = useQuery({
    queryKey: ["changelog"],
    queryFn: () => apiGet<CustomChangelogItem[]>("/changelog"),
    enabled: allowed && online,
    retry: false,
  });

  const crew = useQuery({
    queryKey: ["admin-crew"],
    queryFn: () => apiGet<AdminCrewMember[]>("/admin/crew"),
    enabled: allowed && online,
    retry: false,
  });

  const bingoQuery = useQuery({
    queryKey: ["admin-bingo"],
    queryFn: () => apiGet<AdminBingoTile[]>("/admin/bingo"),
    enabled: allowed && online,
    retry: false,
  });

  const notificationsQuery = useQuery({
    queryKey: ["admin-notifications"],
    queryFn: () => apiGet<AdminBroadcastNotification[]>("/admin/notifications"),
    enabled: allowed && online,
    retry: false,
  });

  useEffect(() => {
    if (Array.isArray(remoteChangelog.data)) {
      writeCustomChangelog(remoteChangelog.data);
    }
  }, [remoteChangelog.data]);

  useEffect(() => {
    if (Array.isArray(bingoQuery.data)) {
      setBingoTiles(bingoQuery.data);
    }
  }, [bingoQuery.data]);

  const entries: CustomChangelogItem[] = Array.isArray(remoteChangelog.data)
    ? remoteChangelog.data
    : readCustomChangelog();

  useEffect(() => {
    if (typeof banner.data?.text === "string") {
      setBannerText(banner.data.text);
    }
  }, [banner.data?.text]);

  const saveBanner = useApiMutation(
    (text: string) => send<BannerState>("PUT", "/live/banner", { text }),
    {
      success: (res) => (res.text ? "Zaktualizowano ogłoszenie dla ekipy" : "Wyczyszczono ogłoszenie"),
      invalidate: [["live-banner"]],
    },
  );

  const createEntryMutation = useApiMutation(
    (payload: { version: string; title: string; notes: string }) =>
      send<CustomChangelogItem>("POST", "/admin/changelog", payload),
    {
      success: () => "Dodano wpis do globalnej listy nowości",
      invalidate: [["changelog"]],
    },
  );

  const deleteEntryMutation = useApiMutation(
    (id: string) => send<{ deleted: boolean }>("DELETE", `/admin/changelog/${id}`),
    {
      success: () => "Usunięto wpis z bazy",
      invalidate: [["changelog"]],
    },
  );

  const saveBingoMutation = useApiMutation(
    (tiles: AdminBingoTile[]) => send<AdminBingoTile[]>("PUT", "/admin/bingo", { tiles }),
    {
      success: () => "Zapisano zmiany w Bingo",
      invalidate: [["admin-bingo"]],
    },
  );

  const createNotifMutation = useApiMutation(
    (payload: { title: string; message: string; tag: string }) =>
      send<AdminBroadcastNotification>("POST", "/admin/notifications", payload),
    {
      success: () => "Wysłano powiadomienie",
      invalidate: [["admin-notifications"]],
    },
  );

  const deleteNotifMutation = useApiMutation(
    (id: string) => send<{ deleted: boolean }>("DELETE", `/admin/notifications/${id}`),
    {
      success: () => "Usunięto powiadomienie",
      invalidate: [["admin-notifications"]],
    },
  );

  const handleCopyCode = (e: React.MouseEvent, code: string, name: string) => {
    e.stopPropagation();
    if (!code) return;
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    toast.success(`Skopiowano kod dla: ${name}`);
    setTimeout(() => setCopiedCode((prev) => (prev === code ? null : prev)), 1800);
  };

  if (status.isError) {
    return <ErrorState error={status.error} onRetry={() => void status.refetch()} testId="admin-status-error" />;
  }
  if (status.isPending) {
    return <LoadingList rows={3} testId="admin-status-loading" />;
  }

  if (!allowed) {
    return (
      <div className="space-y-4">
        <Link
          to="/ustawienia"
          className="inline-flex items-center gap-1 text-sm text-accent-app"
          data-testid="admin-back-link"
        >
          <ArrowLeft className="size-4" /> Ustawienia
        </Link>
        <section className="ios-card space-y-3 rounded-3xl p-5 text-center" data-testid="admin-forbidden">
          <div className="mx-auto flex size-11 items-center justify-center rounded-2xl bg-ios-red/15 text-ios-red">
            <ShieldAlert className="size-5" />
          </div>
          <h1 className="text-xl font-bold">Brak dostępu do panelu admina</h1>
          <p className="text-xs text-zinc-400">
            Konto <span className="font-mono text-zinc-200">{email || "nieznane"}</span> nie jest na liście administratorów.
            Dodaj swój adres w <code className="text-zinc-300">ADMIN_EMAILS</code> w pliku <code className="text-zinc-300">Admin.tsx</code>.
          </p>
        </section>
      </div>
    );
  }

  const addEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !notes.trim()) {
      toast.error("Wpisz tytuł i treść zmiany");
      return;
    }
    const payload = {
      version: version.trim() || "next",
      title: title.trim(),
      notes: notes.trim(),
    };
    if (!online || remoteChangelog.isError) {
      const localItem: CustomChangelogItem = {
        id: `${Date.now()}`,
        ...payload,
        createdAt: new Date().toISOString().slice(0, 10),
      };
      const next = [localItem, ...entries];
      writeCustomChangelog(next);
      queryClient.setQueryData(["changelog"], next);
      setTitle("");
      setNotes("");
      toast.success("Dodano wpis lokalnie (fallback)");
      return;
    }
    createEntryMutation.mutate(payload, {
      onSuccess: () => {
        setTitle("");
        setNotes("");
      },
    });
  };

  const removeEntry = (id: string) => {
    if (!online || remoteChangelog.isError) {
      const next = entries.filter((item) => item.id !== id);
      writeCustomChangelog(next);
      queryClient.setQueryData(["changelog"], next);
      toast.success("Usunięto wpis lokalnie");
      return;
    }
    deleteEntryMutation.mutate(id);
  };

  const handleAddBingoTile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBingoText.trim()) {
      toast.error("Wpisz treść pola Bingo");
      return;
    }
    const nextTile: AdminBingoTile = {
      id: `${Date.now()}-${bingoTiles.length}`,
      index: bingoTiles.length,
      text: newBingoText.trim(),
      completed: false,
      category: newBingoCategory.trim() || "ekipa",
    };
    setBingoTiles((prev) => [...prev, nextTile]);
    setNewBingoText("");
  };

  const handleUpdateBingoText = (id: string, text: string) => {
    setBingoTiles((prev) => prev.map((t) => (t.id === id ? { ...t, text } : t)));
  };

  const handleToggleBingoCompleted = (id: string) => {
    setBingoTiles((prev) =>
      prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t)),
    );
  };

  const handleDeleteBingoTile = (id: string) => {
    setBingoTiles((prev) =>
      prev.filter((t) => t.id !== id).map((t, idx) => ({ ...t, index: idx })),
    );
  };

  const handleSendNotification = (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifTitle.trim() || !notifMessage.trim()) {
      toast.error("Wpisz tytuł i treść powiadomienia");
      return;
    }
    createNotifMutation.mutate(
      {
        title: notifTitle.trim(),
        message: notifMessage.trim(),
        tag: notifTag.trim() || "info",
      },
      {
        onSuccess: () => {
          setNotifTitle("");
          setNotifMessage("");
        },
      },
    );
  };

  const activePerson = crew.data?.find((m) => m.user_id === selectedCrewUid) ?? null;

  return (
    <div className="space-y-5" data-testid="admin-page">
      <div>
        <Link
          to="/ustawienia"
          className="mb-2 inline-flex items-center gap-1 text-sm text-accent-app"
          data-testid="admin-back-link"
        >
          <ArrowLeft className="size-4" /> Ustawienia
        </Link>
        <h1 className="text-3xl font-bold tracking-tight" data-testid="page-title">Panel Admina</h1>
        <p className="text-xs text-zinc-500">Zalogowano jako: {email}</p>
      </div>

      {/* Rzucanie powiadomień */}
      <section className="ios-card space-y-3 rounded-3xl p-4" data-testid="admin-notifications-section">
        <h2 className="flex items-center gap-2 font-bold">
          <BellRing className="size-4 text-accent-app" /> Rzucanie powiadomień
        </h2>
        <form onSubmit={handleSendNotification} className="space-y-2.5">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="notif-title">Tytuł</Label>
              <Input
                id="notif-title"
                value={notifTitle}
                onChange={(e) => setNotifTitle(e.target.value)}
                placeholder="Np. Nowe zmiany w grafiku!"
                className="h-10 bg-black/40"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="notif-tag">Typ</Label>
              <Input
                id="notif-tag"
                value={notifTag}
                onChange={(e) => setNotifTag(e.target.value)}
                placeholder="zmiany / info / pilne"
                className="h-10 bg-black/40 font-mono"
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="notif-msg">Treść powiadomienia</Label>
            <Textarea
              id="notif-msg"
              rows={2}
              value={notifMessage}
              onChange={(e) => setNotifMessage(e.target.value)}
              placeholder="Wpisz wiadomość, która ma polecieć do ekipy..."
              className="bg-black/40"
            />
          </div>
          <Button type="submit" className="w-full rounded-xl" disabled={createNotifMutation.isPending || !online}>
            <Send className="size-4" /> Wyślij powiadomienie
          </Button>
        </form>

        {notificationsQuery.data && notificationsQuery.data.length > 0 && (
          <ul className="space-y-2 pt-1">
            {notificationsQuery.data.map((n) => (
              <li
                key={n.id}
                className="flex items-start justify-between gap-3 rounded-2xl border border-white/[0.06] bg-black/35 p-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-accent-soft/60 px-1.5 py-0.5 font-mono text-[10px] text-accent-app">
                      {n.tag}
                    </span>
                    <span className="text-[11px] text-zinc-500">{n.createdAt}</span>
                  </div>
                  <p className="mt-1 text-sm font-semibold text-white">{n.title}</p>
                  <p className="text-xs whitespace-pre-line text-zinc-300">{n.message}</p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Usuń powiadomienie ${n.title}`}
                  disabled={deleteNotifMutation.isPending}
                  onClick={() => deleteNotifMutation.mutate(n.id)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Edycja Bingo */}
      <section className="ios-card space-y-3 rounded-3xl p-4" data-testid="admin-bingo-section">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-bold">
            <Grid2x2 className="size-4 text-accent-app" /> Edycja Bingo
          </h2>
          <Button
            type="button"
            size="sm"
            className="rounded-xl"
            disabled={saveBingoMutation.isPending || !online}
            onClick={() => saveBingoMutation.mutate(bingoTiles)}
          >
            <Save className="size-4" /> Zapisz Bingo
          </Button>
        </div>

        <form onSubmit={handleAddBingoTile} className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={newBingoText}
            onChange={(e) => setNewBingoText(e.target.value)}
            placeholder="Nowe pole Bingo..."
            className="h-10 flex-1 bg-black/40"
          />
          <Input
            value={newBingoCategory}
            onChange={(e) => setNewBingoCategory(e.target.value)}
            placeholder="Kategoria (np. ekipa)"
            className="h-10 w-full bg-black/40 font-mono sm:w-36"
          />
          <Button type="submit" variant="outline" className="h-10 rounded-xl">
            <Plus className="size-4" /> Dodaj
          </Button>
        </form>

        {bingoQuery.isPending ? (
          <LoadingList rows={2} />
        ) : bingoTiles.length === 0 ? (
          <p className="rounded-2xl bg-black/30 p-3 text-xs text-zinc-500">
            Brak pól Bingo w bazie. Dodaj pierwsze powyżej i kliknij „Zapisz Bingo”.
          </p>
        ) : (
          <ul className="space-y-2">
            {bingoTiles.map((tile, idx) => (
              <li
                key={tile.id}
                className="flex items-center gap-2 rounded-2xl border border-white/[0.06] bg-black/35 p-2.5"
              >
                <button
                  type="button"
                  onClick={() => handleToggleBingoCompleted(tile.id)}
                  title="Przełącz status ukończenia"
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-lg border font-mono text-xs transition",
                    tile.completed
                      ? "border-accent-app bg-accent-app text-black font-bold"
                      : "border-white/15 bg-black/40 text-zinc-400",
                  )}
                >
                  {tile.completed ? "✓" : idx + 1}
                </button>
                <Input
                  value={tile.text}
                  onChange={(e) => handleUpdateBingoText(tile.id, e.target.value)}
                  className="h-9 flex-1 bg-black/40 text-xs"
                />
                <span className="hidden font-mono text-[11px] text-zinc-500 sm:inline">
                  {tile.category}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Usuń pole ${tile.text}`}
                  onClick={() => handleDeleteBingoTile(tile.id)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 1. Globalne ogłoszenie / kafelek na górze Godzin */}
      <section className="ios-card space-y-3 rounded-3xl p-4" data-testid="admin-banner-section">
        <h2 className="flex items-center gap-2 font-bold">
          <Megaphone className="size-4 text-accent-app" /> Globalny kafelek / ogłoszenie
        </h2>
        <p className="text-xs text-zinc-400">
          Wyświetla się na górze widoku <strong className="text-zinc-200">Godziny</strong>. Zostaw puste, żeby ukryć.
        </p>
        <Textarea
          rows={2}
          maxLength={280}
          value={bannerText}
          onChange={(e) => setBannerText(e.target.value)}
          placeholder="Np. Grafik na przyszły tydzień wrzucony, sprawdźcie zmiany..."
          className="bg-black/40"
        />
        <div className="flex gap-2">
          <Button
            type="button"
            className="flex-1 rounded-xl"
            disabled={saveBanner.isPending || !online}
            onClick={() => saveBanner.mutate(bannerText)}
          >
            Zapisz ogłoszenie
          </Button>
          {bannerText.trim() && (
            <Button
              type="button"
              variant="outline"
              className="rounded-xl"
              disabled={saveBanner.isPending || !online}
              onClick={() => {
                setBannerText("");
                saveBanner.mutate("");
              }}
            >
              Wyczyść
            </Button>
          )}
        </div>
      </section>

      {/* 2. Wpisy „Co nowego?” zapisywane w MongoDB Atlas */}
      <section className="ios-card space-y-3 rounded-3xl p-4" data-testid="admin-changelog-section">
        <h2 className="flex items-center gap-2 font-bold">
          <BookOpenCheck className="size-4 text-accent-app" /> Nowości / Changelog (MongoDB Atlas)
        </h2>
        <form onSubmit={addEntry} className="space-y-2.5">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="adm-ver">Wersja</Label>
              <Input
                id="adm-ver"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="2026.12.3"
                className="h-10 bg-black/40 font-mono"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="adm-title">Tytuł zmiany</Label>
              <Input
                id="adm-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Np. Poprawki w wnioskach i nowy panel"
                className="h-10 bg-black/40"
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="adm-notes">Szczegóły (każda linia to osobny punkt)</Label>
            <Textarea
              id="adm-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={"Dodano sekcję nowości w ustawieniach\nPoprawiono odświeżanie listy"}
              className="bg-black/40"
            />
          </div>
          <Button type="submit" className="w-full rounded-xl" disabled={createEntryMutation.isPending}>
            <Plus className="size-4" /> Dodaj wpis do „Co nowego?”
          </Button>
        </form>

        {entries.length > 0 && (
          <ul className="space-y-2 pt-1">
            {entries.map((item) => (
              <li
                key={item.id}
                className="flex items-start justify-between gap-3 rounded-2xl border border-white/[0.06] bg-black/35 p-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-accent-app">{item.version}</span>
                    <span className="text-[11px] text-zinc-500">{item.createdAt}</span>
                  </div>
                  <p className="text-sm font-semibold text-white">{item.title}</p>
                  <p className="mt-1 text-xs whitespace-pre-line text-zinc-300">{item.notes}</p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Usuń wpis ${item.title}`}
                  disabled={deleteEntryMutation.isPending}
                  onClick={() => removeEntry(item.id)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 3. Ekipa — kody użytkowników i podgląd z bazy */}
      <section className="ios-card space-y-3 rounded-3xl p-4" data-testid="admin-crew-section">
        <h2 className="flex items-center gap-2 font-bold">
          <Users className="size-4 text-accent-app" /> Ekipa — kody użytkowników
        </h2>
        <p className="text-xs text-zinc-400">
          Lista osób z bazy (<code className="text-zinc-300">/api/admin/crew</code>) wraz z ich kodami udostępniania. Kliknij kod, aby skopiować.
        </p>
        {crew.isPending ? (
          <LoadingList rows={3} />
        ) : !crew.data?.length ? (
          <p className="rounded-2xl bg-black/30 p-3 text-xs text-zinc-500">
            Brak zapisanych kont lub kodów w bazie.
          </p>
        ) : (
          <div className="space-y-2">
            <ul className="space-y-2">
              {crew.data.map((person) => {
                const isSelected = person.user_id === selectedCrewUid;
                const isCopied = copiedCode === person.code && !!person.code;
                return (
                  <li key={person.user_id}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedCrewUid(isSelected ? null : person.user_id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedCrewUid(isSelected ? null : person.user_id);
                        }
                      }}
                      className={cn(
                        "flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left text-sm transition-colors",
                        isSelected
                          ? "border-accent-app bg-accent-soft/40"
                          : "border-white/[0.06] bg-black/35 hover:bg-black/50",
                      )}
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="truncate font-semibold text-white">{person.name}</p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {person.code ? (
                          <button
                            type="button"
                            onClick={(e) => handleCopyCode(e, person.code, person.name)}
                            title="Kliknij, aby skopiować kod"
                            className="inline-flex items-center gap-1.5 rounded-xl border border-accent-app/40 bg-accent-soft/50 px-2.5 py-1 font-mono text-xs font-semibold text-accent-app transition hover:bg-accent-soft/80"
                          >
                            <span>{person.code}</span>
                            {isCopied ? <Check className="size-3.5" /> : <Copy className="size-3.5 opacity-80" />}
                          </button>
                        ) : (
                          <span className="rounded-xl border border-white/[0.06] bg-white/[0.03] px-2.5 py-1 font-mono text-[11px] text-zinc-500">
                            brak kodu
                          </span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            {activePerson && (
              <div className="space-y-2 rounded-2xl border border-white/10 bg-black/45 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold text-white">{activePerson.name}</p>
                  <div className="flex items-center gap-2">
                    {activePerson.code && (
                      <button
                        type="button"
                        onClick={(e) => handleCopyCode(e, activePerson.code, activePerson.name)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-accent-app/40 bg-accent-soft/40 px-2 py-0.5 font-mono text-xs text-accent-app"
                      >
                        <span>Kod: {activePerson.code}</span>
                        <Copy className="size-3" />
                      </button>
                    )}
                    <span className="inline-flex items-center gap-1 font-mono text-xs text-zinc-300">
                      <Clock className="size-3.5 text-accent-app" /> {activePerson.total_hours} h
                    </span>
                  </div>
                </div>
                {!activePerson.shifts.length ? (
                  <p className="text-xs text-zinc-500">Brak zapisanych zmian w snapshotcie.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {activePerson.shifts.map((sh, i) => (
                      <li
                        key={`${sh.date}-${sh.start}-${i}`}
                        className="flex items-center justify-between rounded-xl bg-white/[0.03] px-2.5 py-1.5"
                      >
                        <span className="font-mono text-zinc-200">{sh.date}</span>
                        <span className="font-mono text-zinc-300">
                          {sh.start || "?"} – {sh.end || "?"}
                        </span>
                        <span className="text-accent-app">
                          {sh.station || sh.label || "Zmiana"}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}