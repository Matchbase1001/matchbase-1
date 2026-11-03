import "server-only";
import type { VaultAuditEvent, VaultPurpose, VaultSecretKind } from "@/lib/vault/types";
import { redactSecretsFromText } from "@/lib/vault/redact";
import type { VaultStore } from "./store";

function newAuditId(): string {
  return `vaut_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Append a vault audit event. Detail is force-redacted — never pass raw secrets.
 */
export async function recordVaultAudit(
  store: VaultStore,
  input: {
    orgId: string;
    employeeId: string;
    kind: VaultSecretKind | "evidence";
    action: VaultAuditEvent["action"];
    purpose: VaultPurpose;
    actorId: string;
    detail: string;
  },
): Promise<VaultAuditEvent> {
  const event: VaultAuditEvent = {
    id: newAuditId(),
    orgId: input.orgId,
    employeeId: input.employeeId,
    kind: input.kind,
    action: input.action,
    purpose: input.purpose,
    actorId: input.actorId,
    detail: redactSecretsFromText(input.detail).slice(0, 500),
    at: new Date().toISOString(),
  };
  await store.appendAudit(event);
  return event;
}
