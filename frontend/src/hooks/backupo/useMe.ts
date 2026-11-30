import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet, type ApiResult } from "@/lib/api";
import { DEFAULT_FEATURES } from "@/lib/format";
import { notifyError, notifySuccess } from "@/lib/notify";
import type { GirData, GirStatus, Settings } from "@/lib/types";

export function useGirStatus() {
  return useQuery({ queryKey: ["gir-status"], queryFn: () => apiGet<GirStatus>("/gir/status") });
}

export function useGirData(enabled: boolean) {
  return useQuery({ queryKey: ["gir-data"], queryFn: () => apiGet<GirData>("/gir/data"), enabled, staleTime: 60_000 });
}

export function useSettings() {
  const q = useQuery({ queryKey: ["settings"], queryFn: () => apiGet<Settings>("/settings") });
  const features = { ...DEFAULT_FEATURES, ...(q.data?.features ?? {}) };
  return { ...q, features };
}

/** Applies the user's accent colour (original applyThemeToDOM). */
export function useApplyTheme(settings: Settings | undefined) {
  useEffect(() => {
    if (!settings) return;
    const hex = settings.accent_color;
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    const root = document.documentElement.style;
    root.setProperty("--accent-color", hex);
    root.setProperty("--accent-soft", `rgba(${r}, ${g}, ${b}, 0.22)`);
    const s = settings.bg_tint_strength;
    root.setProperty("--app-bg", s ? `hsl(${settings.bg_tint_hue} ${s}% 3%)` : "#000000");
  }, [settings]);
}

/** Every write: one result toast with the operation id, then refetch everything so screens agree. */
export function useApiMutation<TVars, TData>(
  fn: (vars: TVars) => Promise<ApiResult<TData>>,
  opts: { success?: (data: TData, vars: TVars) => string; onDone?: (data: TData) => void; invalidate?: string[][] },
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (res, vars) => {
      if (opts.invalidate) opts.invalidate.forEach((k) => void qc.invalidateQueries({ queryKey: k }));
      else void qc.invalidateQueries();
      if (opts.success) notifySuccess(opts.success(res.data, vars), res.requestId);
      opts.onDone?.(res.data);
    },
    onError: notifyError,
  });
}
