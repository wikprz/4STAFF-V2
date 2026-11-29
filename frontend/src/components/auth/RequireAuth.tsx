import { useEffect, useRef } from "react";
import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "@clerk/react";
import { setTokenGetter } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import AppShell from "@/components/AppShell";

/** Installs the Clerk token for the API layer and wipes cached data whenever the signed-in user changes. */
export function AuthBridge({ children }: { children: React.ReactNode }) {
  const { getToken, isLoaded, userId } = useAuth();
  // Set during render (not in an effect) so the first child queries already carry the token.
  setTokenGetter(() => getToken());
  const prev = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!isLoaded) return;
    const current = userId ?? null;
    if (prev.current !== undefined && prev.current !== current) queryClient.clear();
    prev.current = current;
  }, [isLoaded, userId]);
  return <>{children}</>;
}

export function RequireAuth() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded)
    return (
      <div data-testid="session-loading" className="flex min-h-dvh items-center justify-center text-sm text-muted-foreground">
        Sprawdzanie sesji…
      </div>
    );
  if (!isSignedIn) return <Navigate to="/sign-in" replace />;
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
