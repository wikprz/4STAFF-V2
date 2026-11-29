import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./api";

// Exported so auth/session boundaries can wipe it — cached data outlives logout.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: true,
      // Don't hammer the API on client errors (401/403/404/422); retry network/5xx twice.
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
});
