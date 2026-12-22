import "server-only";
import type { Organisation, OrganisationVerification } from "@/lib/domain/types";
import { mapOrganisation } from "@/server/auth/supabase-context";
import { StorageError } from "@/server/db/errors";
import { serviceClient } from "@/server/supabase/clients";

export function verificationSummary(verification: OrganisationVerification | undefined): Record<string, unknown> {
  if (!verification) return {};
  const { status: _status, source: _source, checkedAt: _checkedAt, ...rest } = verification;
  return rest;
}

export async function loadOrganisationById(orgId: string): Promise<Organisation | null> {
  const { data, error } = await serviceClient().from("organisations").select("*").eq("id", orgId).maybeSingle();
  if (error) throw new StorageError(`Could not load organisation: ${error.message}`, "unavailable", { cause: error });
  return data ? mapOrganisation(data as Record<string, unknown>) : null;
}

export async function listLiveOrganisations(): Promise<Organisation[]> {
  const { data, error } = await serviceClient().from("organisations").select("*").order("created_at", { ascending: true });
  if (error) throw new StorageError(`Could not load organisations: ${error.message}`, "unavailable", { cause: error });
  return (data ?? []).map((row) => mapOrganisation(row as Record<string, unknown>));
}

export async function saveOrganisationVerification(org: Organisation): Promise<void> {
  const verification = org.verification;
  const { error } = await serviceClient()
    .from("organisations")
    .update({
      name: org.name,
      abn: org.abn ?? null,
      legal_name: org.legalName ?? null,
      trading_name: org.tradingName ?? null,
      verification_status: verification?.status ?? "unverified",
      verification_source: verification?.source ?? "manual",
      verification_checked_at: verification?.checkedAt ?? null,
      verification_summary: verification ? { ...verificationSummary(verification), status: verification.status, source: verification.source, checkedAt: verification.checkedAt } : {},
      suspended_at: org.suspendedAt ?? null,
      suspended_reason: org.suspendedReason ?? null,
    })
    .eq("id", org.id);
  if (error) throw new StorageError(`Could not save organisation verification: ${error.message}`, "unavailable", { cause: error });
}
