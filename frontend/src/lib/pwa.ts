import { toast } from "sonner";

export const APP_VERSION = "2.0.0";

/** Register the service worker with a controlled update: the new version activates only on user consent. */
export function registerServiceWorker(): void {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", async () => {
    try {
      const reg = await navigator.serviceWorker.register("/sw.js");
      let reloading = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (reloading) return;
        reloading = true;
        window.location.reload();
      });
      const promptUpdate = (worker: ServiceWorker) => {
        toast("Dostępna nowa wersja 4STAFF", {
          description: "Zapisz bieżącą pracę, a następnie odśwież aplikację.",
          duration: Infinity,
          action: { label: "Odśwież", onClick: () => worker.postMessage({ type: "SKIP_WAITING" }) },
        });
      };
      if (reg.waiting && navigator.serviceWorker.controller) promptUpdate(reg.waiting);
      reg.addEventListener("updatefound", () => {
        const installing = reg.installing;
        installing?.addEventListener("statechange", () => {
          if (installing.state === "installed" && navigator.serviceWorker.controller) promptUpdate(installing);
        });
      });
      // Check for a new deploy every 30 minutes.
      setInterval(() => void reg.update(), 30 * 60 * 1000);
    } catch {
      /* SW is an enhancement only */
    }
  });
}
