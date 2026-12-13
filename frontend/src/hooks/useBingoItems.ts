import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { SHIFT_BINGO_ITEMS } from "@/lib/format";

export interface BingoTileItem {
  num: number;
  label: string;
  isFree?: boolean;
}

export function useBingoItems() {
  const q = useQuery({
    queryKey: ["bingo-items"],
    queryFn: () => apiGet<BingoTileItem[]>("/admin/bingo"), // zmień na swój endpoint jeśli jest inny
    staleTime: 5 * 60_000,
    retry: false,
  });

  const items = SHIFT_BINGO_ITEMS.map((def) => {
    const custom = q.data?.find((x) => x.num === def.num);
    return custom?.label?.trim()
      ? { ...def, label: custom.label.trim() }
      : def;
  });

  return { items, isLoading: q.isLoading };
}