import { useState } from "react";
import { FlaskConical, Link2, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useApiMutation } from "@/hooks/useMe";
import { useOnline } from "@/hooks/useOnline";
import { send } from "@/lib/api";
import type { GirConnectIn, GirStatus } from "@/lib/types";

/** Original "Połącz z GIR Staff" (email + PIN) — now verified and stored encrypted by the 4STAFF server. */
export default function ConnectGir() {
  const online = useOnline();
  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  const connect = useApiMutation(
    () => send<GirStatus>("POST", "/gir/connect", { email: email.trim(), pin } satisfies GirConnectIn),
    { success: (d) => `Połączono z GIR Staff${d.employee_name ? ` — ${d.employee_name}` : ""}${d.imported_identities ? " · przeniesiono dane z poprzedniej wersji 4Staff (znajomi, kod, notatki)" : ""}` },
  );
  const demo = useApiMutation(() => send<GirStatus>("POST", "/gir/demo"), { success: () => "Uruchomiono Tryb Demo" });
  return (
    <form
      className="ios-card space-y-4 rounded-3xl p-6"
      data-testid="gir-connect-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!email.trim() || !pin || connect.isPending || !online) return;
        connect.mutate(undefined);
      }}
    >
      <div className="flex items-center gap-3">
        <div className="flex size-11 items-center justify-center rounded-2xl bg-accent-soft text-accent-app"><Link2 className="size-5" /></div>
        <div>
          <h2 className="text-lg font-bold">Połącz konto GIR Staff</h2>
          <p className="text-xs text-zinc-400">Grafik, godziny i wnioski pobierane są prosto z GIR.</p>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="gir-email">Email do GIR Staff</Label>
        <Input id="gir-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 bg-black/40" data-testid="gir-email-input" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="gir-pin">PIN</Label>
        <Input id="gir-pin" type="password" inputMode="numeric" autoComplete="current-password" value={pin} onChange={(e) => setPin(e.target.value)} className="h-11 bg-black/40" data-testid="gir-pin-input" />
      </div>
      <Button type="submit" className="h-11 w-full rounded-xl text-base" disabled={!email.trim() || !pin || connect.isPending || !online} data-testid="gir-connect-button">
        {connect.isPending && <Loader2 className="size-4 animate-spin" />} {connect.isPending ? "Łączenie…" : "Połącz"}
      </Button>
      <Button type="button" variant="ghost" className="w-full" disabled={demo.isPending || !online} onClick={() => demo.mutate(undefined)} data-testid="gir-demo-button">
        {demo.isPending ? <Loader2 className="size-4 animate-spin" /> : <FlaskConical className="size-4" />} Wypróbuj w Trybie Demo
      </Button>
      <p className="flex items-start gap-2 text-[11px] text-zinc-500">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0" /> PIN jest szyfrowany i używany tylko do odświeżania sesji GIR. Możesz go usunąć w Ustawieniach.
      </p>
    </form>
  );
}
