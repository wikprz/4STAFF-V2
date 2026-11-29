import { toast } from "sonner";
import { ApiError, describeError } from "./api";
import { queryClient } from "./queryClient";

export function notifySuccess(message: string, requestId?: string): void {
  toast.success(message, { description: requestId ? `ID operacji: ${requestId}` : undefined });
}

export function notifyError(err: unknown): void {
  const { message, details, requestId } = describeError(err);
  const description = [details, requestId ? `ID błędu: ${requestId}` : ""].filter(Boolean).join(" · ");
  toast.error(message, {
    description: description || undefined,
    duration: 9000,
    action: requestId
      ? { label: "Kopiuj ID", onClick: () => void navigator.clipboard?.writeText(requestId) }
      : undefined,
  });
  // A conflict means our view is stale: pull fresh state everywhere so screens agree again.
  if (err instanceof ApiError && err.status === 409) void queryClient.invalidateQueries();
}
