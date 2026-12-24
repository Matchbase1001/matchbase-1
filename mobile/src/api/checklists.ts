import { useQuery } from "@tanstack/react-query";
import { api } from "./client";

export interface TodayChecklist {
  id: string;
  workplaceId: string;
  title: string;
  date: string;
  doneCount: number;
  items: { text: string; done: { by: string; at: string } | null }[];
}

export const CHECKLISTS_KEY = ["teams", "checklists"] as const;

export function useChecklists(workplaceId?: string) {
  return useQuery({
    queryKey: [...CHECKLISTS_KEY, workplaceId ?? "all"],
    queryFn: () => api.get<{ canManage: boolean; checklists: TodayChecklist[] }>(`/teams/checklists${workplaceId ? `?workplaceId=${encodeURIComponent(workplaceId)}` : ""}`),
  });
}
