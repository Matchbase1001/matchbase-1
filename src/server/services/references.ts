import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/config/env";
import type { ReferenceCheck } from "@/lib/references";
import { dataMode } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { serviceClient } from "@/server/supabase/clients";

type DemoRefs = { referenceChecks?: ReferenceCheck[] };

export async function listReferences(orgId: string, applicationId: string): Promise<ReferenceCheck[]> {
  if (dataMode() === "demo") return ((db() as DemoRefs).referenceChecks ?? []).filter((r) => r.orgId === orgId && r.applicationId === applicationId);
  const { data } = await serviceClient().from("reference_checks").select("data").eq("org_id", orgId).eq("application_id", applicationId);
  return (data ?? []).map((r) => r.data as ReferenceCheck);
}

export async function getReference(id: string): Promise<ReferenceCheck | null> {
  if (dataMode() === "demo") return ((db() as DemoRefs).referenceChecks ?? []).find((r) => r.id === id) ?? null;
  const { data } = await serviceClient().from("reference_checks").select("data").eq("id", id).maybeSingle();
  return (data?.data as ReferenceCheck) ?? null;
}

export async function saveReference(r: ReferenceCheck): Promise<void> {
  if (dataMode() === "demo") {
    const s = db() as DemoRefs;
    s.referenceChecks = [...(s.referenceChecks ?? []).filter((x) => x.id !== r.id), r];
    commit();
    return;
  }
  const { error } = await serviceClient().from("reference_checks").upsert({ id: r.id, org_id: r.orgId, application_id: r.applicationId, data: r }, { onConflict: "id" });
  if (error) throw new Error(`Couldn't save the reference: ${error.message}`);
}

const sign = (body: string) => createHmac("sha256", env.SESSION_SECRET).update(`reference:${body}`).digest("base64url");

export function referenceToken(id: string): string {
  const body = Buffer.from(JSON.stringify({ r: id, e: Date.now() + 21 * 86_400_000 })).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function readReferenceToken(token: string): string | null {
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const a = Buffer.from(sign(body));
  const b = Buffer.from(mac);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { r: string; e: number };
    return p.e > Date.now() ? p.r : null;
  } catch {
    return null;
  }
}
