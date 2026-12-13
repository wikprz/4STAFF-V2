import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiGet } from "@/lib/api";
import { useOnline } from "@/hooks/useOnline";
import { ADMIN_CHANGELOG_STORAGE_KEY, type CustomChangelogItem } from "@/pages/Admin";
import { cn } from "@/lib/utils";

export const BASE_CHANGELOG_VERSION = "2026.12.2";
const SEEN_VERSION_STORAGE_KEY = "4staff_seen_changelog_v1";

interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  items: string[];
}

const STATIC_CHANGELOG: ChangelogEntry[] = [
  {
    version: "2026.12.2",
    date: "Grudzień 2026",
    title: "Porządki, koło koloru i świąteczny akcent",
    items: [
      "Dodano koło wyboru koloru akcentu w Ustawieniach.",
      "Usunięto czat ekipy ze strony Znajomych oraz z opcji powiadomień.",
      "Dodano ukryty przycisk 🎄 w sekcji Kolor akcentu (widoczny w grudniu, domyślnie wyłączony) włączający lampki świąteczne na obramowaniu ekranu.",
    ],
  },
  {
    version: "2026.12.1",
    date: "Grudzień 2026",
    title: "Wnioski, znajomi i kafelki na ekranie godzin",
    items: [
      "Kalendarz wniosków w zakładce Wnioski automatycznie blokuje dni po zamkniętym terminie oraz dni z już wysłanym wnioskiem.",
      "Porównywarka i podgląd grafiku znajomych pod /ekipa oraz /ekipa/:kod z kontrolą udostępniania godzin, stawki i notatek.",
      "Wyróżnienia i ogłoszenia na górze ekranu Godziny oraz podgląd zmian w grafiku.",
    ],
  },
];

const GUIDE_SECTIONS = [
  {
    title: "Godziny i zarobki",
    desc: "Przeglądaj zmiany, rejestrację wejść/wyjść oraz szacowane zarobki i wykresy. Przyciskiem «Odśwież» dociągniesz świeże dane z GIR Staff, a baner zmian w grafiku możesz ukryć po zapoznaniu się.",
  },
  {
    title: "Wnioski i dyspozycyjność",
    desc: "W zakładce Wnioski wybierasz dni w kalendarzu, ustawiasz typ wniosku (lub korzystasz z gotowych szablonów) i wysyłasz do GIR. Dni zablokowane krzyżykiem są już po terminie albo mają już wysłany wniosek.",
  },
  {
    title: "Znajomi i udostępnianie",
    desc: "W zakładce Znajomi masz swój kod do kopiowania/odświeżania oraz przełączniki, co udostępniasz innym (grafik, godziny, stawka, notatki/Bingo). Kod znajomego pozwala podejrzeć jego kalendarz i porównać nakładające się zmiany.",
  },
  {
    title: "Ustawienia i powiadomienia",
    desc: "Ustawisz tu stawkę godzinową, premie/groszki, Medicover, kolor akcentu, włączniki funkcji oraz przypomnienia przed zmianą, o zmianach w grafiku i o wrzuceniu dyspozycyjności.",
  },
];

function mapCustomToEntries(items: CustomChangelogItem[]): ChangelogEntry[] {
  return items.map((item) => ({
    version: item.version,
    date: item.date || item.createdAt,
    title: item.title,
    items: item.notes
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  }));
}

function readLocalAdminEntries(): ChangelogEntry[] {
  try {
    const raw = localStorage.getItem(ADMIN_CHANGELOG_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(parsed)) return [];
    return mapCustomToEntries(parsed as CustomChangelogItem[]);
  } catch {
    return [];
  }
}

export function getMergedChangelog(remoteItems?: CustomChangelogItem[]): ChangelogEntry[] {
  const dynamicEntries = Array.isArray(remoteItems)
    ? mapCustomToEntries(remoteItems)
    : readLocalAdminEntries();
  return [...dynamicEntries, ...STATIC_CHANGELOG];
}

export function getLatestChangelogVersion(remoteItems?: CustomChangelogItem[]): string {
  const merged = getMergedChangelog(remoteItems);
  return merged[0]?.version || BASE_CHANGELOG_VERSION;
}

export const LATEST_CHANGELOG_VERSION = getLatestChangelogVersion();

export function hasUnreadChangelog(latestVersion = LATEST_CHANGELOG_VERSION): boolean {
  try {
    return localStorage.getItem(SEEN_VERSION_STORAGE_KEY) !== latestVersion;
  } catch {
    return false;
  }
}

export function markChangelogSeen(version = LATEST_CHANGELOG_VERSION): void {
  try {
    localStorage.setItem(SEEN_VERSION_STORAGE_KEY, version);
  } catch {
    // ignorujemy błędy storage
  }
}

function ModalFrame({
  open,
  onClose,
  title,
  icon,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="ios-card flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-white/10"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3.5">
          <div className="flex items-center gap-2 font-bold">
            {icon}
            <span>{title}</span>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Zamknij">
            <X className="size-4" />
          </Button>
        </div>
        <div className="space-y-4 overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
}

export function ChangelogModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const online = useOnline();
  const remote = useQuery({
    queryKey: ["changelog"],
    queryFn: () => apiGet<CustomChangelogItem[]>("/changelog"),
    enabled: open && online,
    retry: false,
  });

  const entries = useMemo(() => getMergedChangelog(remote.data), [remote.data]);
  const topVersion = entries[0]?.version || BASE_CHANGELOG_VERSION;

  useEffect(() => {
    if (open) markChangelogSeen(topVersion);
  }, [open, topVersion]);

  return (
    <ModalFrame open={open} onClose={onClose} title="Co nowego?" icon={<Sparkles className="size-4 text-accent-app" />}>
      {entries.map((entry, idx) => (
        <div
          key={`${entry.version}-${entry.title}-${idx}`}
          className={cn(
            "space-y-2 rounded-2xl border p-3.5",
            idx === 0 ? "border-accent-app/35 bg-accent-soft/40" : "border-white/[0.06] bg-black/35",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-white">{entry.title}</p>
            <span className="rounded-full bg-black/50 px-2.5 py-0.5 font-mono text-[11px] text-zinc-300">
              {entry.version}
            </span>
          </div>
          <p className="text-[11px] text-zinc-400">{entry.date}</p>
          <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-zinc-200">
            {entry.items.map((item, i) => (
              <li key={`${i}-${item}`}>{item}</li>
            ))}
          </ul>
        </div>
      ))}
    </ModalFrame>
  );
}

export function GuideModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <ModalFrame open={open} onClose={onClose} title="Instrukcja obsługi" icon={<BookOpen className="size-4 text-accent-app" />}>
      <p className="text-xs text-zinc-400">
        Szybki przewodnik po najważniejszych funkcjach 4Staff dla ekipy.
      </p>
      <div className="space-y-2.5">
        {GUIDE_SECTIONS.map((s) => (
          <div key={s.title} className="space-y-1 rounded-2xl border border-white/[0.06] bg-black/35 p-3.5">
            <p className="text-sm font-bold text-white">{s.title}</p>
            <p className="text-xs leading-relaxed text-zinc-300">{s.desc}</p>
          </div>
        ))}
      </div>
    </ModalFrame>
  );
}
