// Browser notifications (original sendBrowserPush): shown while 4Staff is open or running in the background.
export const pushSupported = () => typeof window !== "undefined" && "Notification" in window;
export const pushPermission = (): NotificationPermission | "unsupported" => (pushSupported() ? Notification.permission : "unsupported");

export async function requestPushPermission(): Promise<NotificationPermission | "unsupported"> {
  if (!pushSupported()) return "unsupported";
  return Notification.requestPermission();
}

export async function sendBrowserPush(title: string, body: string, tag: string): Promise<boolean> {
  if (!pushSupported() || Notification.permission !== "granted") return false;
  const opts = { body, tag, icon: "/icon-192.png", badge: "/icon-192.png" };
  try {
    // Through the service worker where possible: required on Android/installed PWA.
    const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
    if (reg) await reg.showNotification(title, opts);
    else new Notification(title, opts);
    return true;
  } catch {
    return false;
  }
}

/** "Already notified" keys survive reloads so a reminder never fires twice. */
export function onceKey(key: string): boolean {
  const store = "4staff_notified_v1";
  let seen: string[] = [];
  try { seen = JSON.parse(localStorage.getItem(store) || "[]"); } catch { /* fresh */ }
  if (seen.includes(key)) return false;
  localStorage.setItem(store, JSON.stringify([...seen.slice(-300), key]));
  return true;
}

// ---- Web Push: notifications while 4Staff is fully closed (server sends them, the service worker shows them) ----
const SERVER_FLAG = "4staff_server_push_v1";
export const serverPushSupported = () =>
  pushSupported() && "serviceWorker" in navigator && typeof window !== "undefined" && "PushManager" in window;
/** This device receives server pushes → the in-app reminders stay quiet to avoid doubles. */
export const serverPushOnThisDevice = () => localStorage.getItem(SERVER_FLAG) === "1";

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob((b64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function currentServerSubscription(): Promise<PushSubscription | null> {
  if (!serverPushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** Ask the browser for a push subscription; returns the JSON to register with the backend. */
export async function createServerSubscription(publicKey: string): Promise<PushSubscriptionJSON> {
  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  const sub = existing ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  localStorage.setItem(SERVER_FLAG, "1");
  return sub.toJSON();
}

export async function dropServerSubscription(): Promise<string | null> {
  localStorage.removeItem(SERVER_FLAG);
  const sub = await currentServerSubscription();
  if (!sub) return null;
  const endpoint = sub.endpoint;
  await sub.unsubscribe().catch(() => undefined);
  return endpoint;
}
