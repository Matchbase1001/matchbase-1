import "server-only";
import type { CipherEnvelope, VaultChangeRequest, VaultPurpose, VaultSecretKind } from "@/lib/vault/types";
import { VaultError } from "@/lib/vault/types";
import type { VaultActor } from "./access";
import { assertVaultAccess } from "./access";
import { recordVaultAudit } from "./audit";
import type { VaultStore } from "./store";

function newChangeId(): string {
  return `vch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Dual-control / change verification for updates to existing vault secrets.
 * Initial writes (no existing item) skip this hook; replacements create a
 * pending change that a different actor with payroll:approve must confirm.
 */
export async function requestVaultChange(opts: {
  store: VaultStore;
  actor: VaultActor;
  orgId: string;
  employeeId: string;
  kind: VaultSecretKind;
  purpose: VaultPurpose;
  proposedEnvelope: CipherEnvelope;
  proposedMasked: string;
}): Promise<VaultChangeRequest> {
  assertVaultAccess({
    actor: opts.actor,
    orgId: opts.orgId,
    employeeId: opts.employeeId,
    kind: opts.kind,
    purpose: opts.purpose,
    op: "write",
  });

  const req: VaultChangeRequest = {
    id: newChangeId(),
    orgId: opts.orgId,
    employeeId: opts.employeeId,
    kind: opts.kind,
    status: "pending",
    requestedBy: opts.actor.userId,
    proposedEnvelope: opts.proposedEnvelope,
    proposedMasked: opts.proposedMasked,
    purpose: opts.purpose,
    createdAt: new Date().toISOString(),
  };
  await opts.store.putChangeRequest(req);
  await recordVaultAudit(opts.store, {
    orgId: opts.orgId,
    employeeId: opts.employeeId,
    kind: opts.kind,
    action: "change_requested",
    purpose: opts.purpose,
    actorId: opts.actor.userId,
    detail: `Change request ${req.id} created; masked=${opts.proposedMasked}`,
  });
  return req;
}

export async function resolveVaultChange(opts: {
  store: VaultStore;
  actor: VaultActor;
  changeId: string;
  decision: "approved" | "rejected";
  note?: string;
}): Promise<VaultChangeRequest> {
  const req = await opts.store.getChangeRequest(opts.changeId);
  if (!req) throw new VaultError("NOT_FOUND", "Vault change request not found.");
  if (req.status !== "pending") throw new VaultError("INVALID", `Change request is already ${req.status}.`);

  if (opts.actor.userId === req.requestedBy) {
    throw new VaultError("DUAL_CONTROL_REQUIRED", "The requester cannot approve their own vault change (dual control).");
  }

  assertVaultAccess({
    actor: opts.actor,
    orgId: req.orgId,
    employeeId: req.employeeId,
    kind: req.kind,
    purpose: "change_verification",
    op: "write",
  });

  const resolved: VaultChangeRequest = {
    ...req,
    status: opts.decision,
    resolvedAt: new Date().toISOString(),
    resolvedBy: opts.actor.userId,
    resolutionNote: opts.note?.slice(0, 300),
  };
  await opts.store.putChangeRequest(resolved);
  await recordVaultAudit(opts.store, {
    orgId: req.orgId,
    employeeId: req.employeeId,
    kind: req.kind,
    action: opts.decision === "approved" ? "change_approved" : "change_rejected",
    purpose: "change_verification",
    actorId: opts.actor.userId,
    detail: `Change ${req.id} ${opts.decision}`,
  });
  return resolved;
}
