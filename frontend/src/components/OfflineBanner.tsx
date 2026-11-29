import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { WifiOff } from "lucide-react";
import { toast } from "sonner";
import { useOnline } from "@/hooks/useOnline";

export default function OfflineBanner() {
  const online = useOnline();
  const qc = useQueryClient();
  const wasOffline = useRef(false);

  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      return;
    }
    if (wasOffline.current) {
      wasOffline.current = false;
      toast.success("Połączenie przywrócone", { description: "Odświeżam dane z serwera." });
      void qc.invalidateQueries();
    }
  }, [online, qc]);

  if (online) return null;
  return (
    <div
      role="status"
      data-testid="offline-banner"
      className="animate-banner-in sticky top-0 z-50 flex items-start gap-3 border-b border-ios-orange/30 bg-ios-orange/15 px-4 py-3 text-sm text-orange-200"
    >
      <WifiOff className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p>
        <span className="font-semibold">Jesteś offline.</span> Wyświetlane dane mogą być nieaktualne, a zapisy są
        zablokowane do czasu przywrócenia połączenia — nic nie zostanie wysłane w tle.
      </p>
    </div>
  );
}
