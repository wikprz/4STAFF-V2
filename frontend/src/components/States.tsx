import { AlertTriangle, Inbox, RotateCw } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { describeError } from "@/lib/api";
import { cn } from "@/lib/utils";

export function LoadingList({ rows = 3, testId = "loading-state" }: { rows?: number; testId?: string }) {
  return (
    <div data-testid={testId} className="space-y-3" aria-busy="true" aria-label="Ładowanie">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-20 animate-pulse rounded-xl border bg-white/[0.04]" />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  text,
  icon: Icon = Inbox,
  action,
  testId = "empty-state",
}: {
  title: string;
  text?: string;
  icon?: LucideIcon;
  action?: React.ReactNode;
  testId?: string;
}) {
  return (
    <div data-testid={testId} className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-white/10 bg-ios-card p-6">
      <div className="flex size-10 items-center justify-center rounded-lg bg-secondary text-muted-foreground">
        <Icon className="size-5" aria-hidden />
      </div>
      <div>
        <p className="font-semibold">{title}</p>
        {text && <p className="mt-1 text-sm text-muted-foreground">{text}</p>}
      </div>
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry, testId = "error-state" }: { error: unknown; onRetry?: () => void; testId?: string }) {
  const { message, requestId } = describeError(error);
  return (
    <div data-testid={testId} className="flex flex-col items-start gap-3 rounded-xl border border-ios-red/30 bg-ios-red/10 p-5 text-red-200">
      <div className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="size-4" aria-hidden /> Nie udało się wczytać danych
      </div>
      <p className="text-sm">{message}</p>
      {requestId && (
        <p className="font-mono text-xs" data-testid={`${testId}-request-id`}>
          ID błędu: {requestId}
        </p>
      )}
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} data-testid={`${testId}-retry-button`}>
          <RotateCw className="size-3.5" /> Spróbuj ponownie
        </Button>
      )}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl" data-testid="page-title">
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
