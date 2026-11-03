import "server-only";
import type { Permission } from "@/lib/access/permissions";
import type { VaultPurpose, VaultSecretKind } from "@/lib/vault/types";
import { VaultError } from "@/lib/vault/types";

/**
 * Purpose → permission mapping for vault plaintext operations.
 * Masked/status reads only need payroll:view (handled separately).
 * security_audit_metadata never grants plaintext.
 */
const WRITE_PURPOSES: ReadonlySet<VaultPurpose> = new Set([
  "payroll_setup",
  "employee_self_service",
  "change_verification",
  "key_rotation",
  "retention_purge",
]);

const PLAINTEXT_READ_PURPOSES: ReadonlySet<VaultPurpose> = new Set([
  "aba_export",
  "stp_reporting",
  "payroll_setup",
  "employee_self_service",
  "change_verification",
  "key_rotation",
  "retention_purge",
]);

export function purposeAllowsPlaintext(purpose: VaultPurpose): boolean {
  return PLAINTEXT_READ_PURPOSES.has(purpose);
}

export function purposeAllowsWrite(purpose: VaultPurpose): boolean {
  return WRITE_PURPOSES.has(purpose);
}

/** Permissions any one of which satisfies the purpose for org members. */
export function permissionsForPurpose(purpose: VaultPurpose, op: "read" | "write"): Permission[] {
  switch (purpose) {
    case "payroll_setup":
      return op === "write" ? ["payroll:manage_data"] : ["payroll:manage_data", "payroll:view"];
    case "aba_export":
      return ["payroll:export_aba"];
    case "stp_reporting":
      return ["payroll:report"];
    case "change_verification":
      return ["payroll:approve"];
    case "security_audit_metadata":
      return ["settings:manage", "payroll:manage_data"];
    case "ui_masked_display":
      return ["payroll:view", "payroll:manage_data", "employees:view"];
    case "retention_purge":
      return ["payroll:manage_data", "settings:manage"];
    case "key_rotation":
      return ["settings:manage"];
    case "employee_self_service":
      // Caller must additionally prove employee ownership — permission alone is insufficient.
      return [];
    default: {
      const _e: never = purpose;
      return _e;
    }
  }
}

export type VaultActor = {
  userId: string;
  /** Resolved org member permissions (empty for pure employee self-service). */
  permissions: readonly Permission[];
  /** When set, actor is the employee whose vault is being accessed. */
  selfEmployeeId?: string;
};

export function assertVaultAccess(opts: {
  actor: VaultActor;
  orgId: string;
  employeeId: string;
  kind: VaultSecretKind | "evidence";
  purpose: VaultPurpose;
  op: "read" | "write" | "mask";
}): void {
  const { actor, employeeId, purpose, op } = opts;

  if (op === "write" && !purposeAllowsWrite(purpose)) {
    throw new VaultError("DENIED", `Purpose "${purpose}" cannot write vault secrets.`);
  }
  if (op === "read" && !purposeAllowsPlaintext(purpose)) {
    throw new VaultError("DENIED", `Purpose "${purpose}" cannot read vault plaintext.`);
  }

  if (purpose === "employee_self_service") {
    if (!actor.selfEmployeeId || actor.selfEmployeeId !== employeeId) {
      throw new VaultError("DENIED", "Employee self-service vault access requires ownership of the employee record.");
    }
    return;
  }

  if (op === "mask") {
    const ok =
      actor.permissions.includes("payroll:view") ||
      actor.permissions.includes("payroll:manage_data") ||
      actor.permissions.includes("employees:view");
    if (!ok) throw new VaultError("DENIED", "Masked vault status requires payroll:view or employees:view.");
    return;
  }

  const needed = permissionsForPurpose(purpose, op === "write" ? "write" : "read");
  if (needed.length === 0) {
    throw new VaultError("DENIED", `No org permission mapping for purpose "${purpose}".`);
  }
  const allowed = needed.some((p) => actor.permissions.includes(p));
  if (!allowed) {
    throw new VaultError(
      "DENIED",
      `Vault ${op} denied for purpose "${purpose}" (requires one of: ${needed.join(", ")}).`,
    );
  }
}
