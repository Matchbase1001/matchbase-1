import "server-only";
import type { Checklist } from "@/lib/workforce/checklists";
import { dataMode } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { serviceClient } from "@/server/supabase/clients";

type Demo = { checklists?: Checklist[] };

export async function listChecklists(orgId: string, workplaceIds: string[]): Promise<Checklist[]> {
  if (dataMode() === "demo") return ((db() as Demo).checklists ?? []).filter((c) => c.orgId === orgId && workplaceIds.includes(c.workplaceId));
  if (!workplaceIds.length) return [];
  const { data, error } = await serviceClient().from("team_checklists").select("data").eq("org_id", orgId).in("workplace_id", workplaceIds);
  if (error) throw new Error(`Couldn't load checklists: ${error.message}`);
  return (data ?? []).map((r) => r.data as Checklist);
}

export async function saveChecklist(c: Checklist): Promise<void> {
  if (dataMode() === "demo") {
    const s = db() as Demo;
    s.checklists = [...(s.checklists ?? []).filter((x) => x.id !== c.id), c];
    commit();
    return;
  }
  const { error } = await serviceClient().from("team_checklists").upsert({ id: c.id, org_id: c.orgId, workplace_id: c.workplaceId, data: c }, { onConflict: "id" });
  if (error) throw new Error(`Couldn't save the checklist: ${error.message}`);
}

export async function deleteChecklist(orgId: string, id: string): Promise<void> {
  if (dataMode() === "demo") {
    const s = db() as Demo;
    s.checklists = (s.checklists ?? []).filter((x) => !(x.id === id && x.orgId === orgId));
    commit();
    return;
  }
  await serviceClient().from("team_checklists").delete().eq("id", id).eq("org_id", orgId);
}
