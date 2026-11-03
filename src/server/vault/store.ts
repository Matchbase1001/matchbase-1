import "server-only";
import type {
  VaultAuditEvent,
  VaultChangeRequest,
  VaultEvidenceRecord,
  VaultItemRecord,
  VaultSecretKind,
} from "@/lib/vault/types";

/**
 * Persistence boundary for vault ciphertext + audit.
 * Demo/tests use the in-memory store. Supabase table shape matches the migration;
 * a durable adapter is wired when APP_DATA_MODE=supabase (not applied live here).
 */
export interface VaultStore {
  getItem(orgId: string, employeeId: string, kind: VaultSecretKind): Promise<VaultItemRecord | null>;
  upsertItem(item: VaultItemRecord): Promise<VaultItemRecord>;
  deleteItem(orgId: string, employeeId: string, kind: VaultSecretKind): Promise<void>;
  listItemsForEmployee(orgId: string, employeeId: string): Promise<VaultItemRecord[]>;

  appendAudit(event: VaultAuditEvent): Promise<void>;
  listAudit(orgId: string, opts?: { employeeId?: string; limit?: number }): Promise<VaultAuditEvent[]>;

  putChangeRequest(req: VaultChangeRequest): Promise<void>;
  getChangeRequest(id: string): Promise<VaultChangeRequest | null>;
  listPendingChanges(orgId: string): Promise<VaultChangeRequest[]>;

  putEvidence(rec: VaultEvidenceRecord): Promise<void>;
  getEvidence(orgId: string, evidenceId: string): Promise<VaultEvidenceRecord | null>;
  listEvidence(orgId: string, employeeId: string): Promise<VaultEvidenceRecord[]>;
}

type MemoryState = {
  items: Map<string, VaultItemRecord>;
  audit: VaultAuditEvent[];
  changes: Map<string, VaultChangeRequest>;
  evidence: Map<string, VaultEvidenceRecord>;
};

function itemKey(orgId: string, employeeId: string, kind: VaultSecretKind) {
  return `${orgId}::${employeeId}::${kind}`;
}

export function createMemoryVaultStore(seed?: Partial<MemoryState>): VaultStore {
  const state: MemoryState = {
    items: seed?.items ?? new Map(),
    audit: seed?.audit ?? [],
    changes: seed?.changes ?? new Map(),
    evidence: seed?.evidence ?? new Map(),
  };

  return {
    async getItem(orgId, employeeId, kind) {
      return state.items.get(itemKey(orgId, employeeId, kind)) ?? null;
    },
    async upsertItem(item) {
      state.items.set(itemKey(item.orgId, item.employeeId, item.kind), item);
      return item;
    },
    async deleteItem(orgId, employeeId, kind) {
      state.items.delete(itemKey(orgId, employeeId, kind));
    },
    async listItemsForEmployee(orgId, employeeId) {
      return [...state.items.values()].filter((i) => i.orgId === orgId && i.employeeId === employeeId);
    },
    async appendAudit(event) {
      state.audit.unshift(event);
    },
    async listAudit(orgId, opts) {
      const limit = opts?.limit ?? 100;
      return state.audit
        .filter((e) => e.orgId === orgId && (!opts?.employeeId || e.employeeId === opts.employeeId))
        .slice(0, limit);
    },
    async putChangeRequest(req) {
      state.changes.set(req.id, req);
    },
    async getChangeRequest(id) {
      return state.changes.get(id) ?? null;
    },
    async listPendingChanges(orgId) {
      return [...state.changes.values()].filter((c) => c.orgId === orgId && c.status === "pending");
    },
    async putEvidence(rec) {
      state.evidence.set(rec.id, rec);
    },
    async getEvidence(orgId, evidenceId) {
      const rec = state.evidence.get(evidenceId);
      if (!rec || rec.orgId !== orgId) return null;
      return rec;
    },
    async listEvidence(orgId, employeeId) {
      return [...state.evidence.values()].filter((e) => e.orgId === orgId && e.employeeId === employeeId);
    },
  };
}

/** Process-local store for demo / unit tests (not durable). */
let shared: VaultStore | null = null;

export function getMemoryVaultStore(): VaultStore {
  if (!shared) shared = createMemoryVaultStore();
  return shared;
}

/** Test helper — reset shared memory vault. */
export function resetMemoryVaultStore(): void {
  shared = createMemoryVaultStore();
}
