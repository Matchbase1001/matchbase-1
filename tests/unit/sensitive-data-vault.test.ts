import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";

/**
 * Synthetic identifiers only — ATO-style test TFN / fake BSB+account.
 * Never use real employee data in these tests.
 */
const SYNTHETIC_TFN = "123456782";
const SYNTHETIC_BSB = "062000";
const SYNTHETIC_ACCOUNT = "12345678";
const SYNTHETIC_SUPER = "SM987654321";

describe("vault mask helpers", () => {
  it("masks TFN / bank / super without exposing full values", async () => {
    const { maskTfn, maskBankAccount, maskSuperMember, looksLikeTfn } = await import("@/lib/vault/mask");
    expect(maskTfn(SYNTHETIC_TFN)).toBe("TFN •••••782");
    expect(maskBankAccount(SYNTHETIC_BSB, SYNTHETIC_ACCOUNT)).toBe("BSB •••-000 · Acc ••••5678");
    expect(maskSuperMember(SYNTHETIC_SUPER)).toBe("Member ••••4321");
    expect(looksLikeTfn(SYNTHETIC_TFN)).toBe(true);
    expect(maskTfn(SYNTHETIC_TFN)).not.toContain(SYNTHETIC_TFN);
  });
});

describe("vault envelope crypto", () => {
  it("round-trips AES-GCM envelope encryption with AAD binding", async () => {
    const { envelopeEncrypt, envelopeDecryptUtf8, vaultAad } = await import("@/lib/vault/crypto");
    const kek = randomBytes(32);
    const aad = vaultAad("org_test", "emp_test", "tfn");
    const envelope = envelopeEncrypt({ plaintext: SYNTHETIC_TFN, kek, keyVersion: "test:v1", aad });
    expect(envelope.alg).toBe("aes-256-gcm");
    expect(envelope.ciphertext).not.toContain(SYNTHETIC_TFN);
    expect(envelopeDecryptUtf8({ envelope, kek })).toBe(SYNTHETIC_TFN);
  });

  it("rejects decrypt when AAD is tampered", async () => {
    const { envelopeEncrypt, envelopeDecryptUtf8, VaultError } = await import("@/lib/vault");
    const kek = randomBytes(32);
    const envelope = envelopeEncrypt({
      plaintext: SYNTHETIC_ACCOUNT,
      kek,
      keyVersion: "test:v1",
      aad: "vault:org:emp:bank_account",
    });
    const tampered = { ...envelope, aad: "vault:org:other:bank_account" };
    expect(() => envelopeDecryptUtf8({ envelope: tampered, kek })).toThrow(VaultError);
  });
});

describe("vault redaction guards", () => {
  it("redacts TFN-shaped runs and sensitive keys", async () => {
    const { redactSecretsFromText, redactSensitiveDeep, assertNoSecretsInPayload, SENSITIVE_REDACTION_TOKEN } =
      await import("@/lib/vault/redact");
    expect(redactSecretsFromText(`TFN is ${SYNTHETIC_TFN} ok`)).toContain(SENSITIVE_REDACTION_TOKEN);
    expect(redactSecretsFromText(`TFN is ${SYNTHETIC_TFN} ok`)).not.toContain(SYNTHETIC_TFN);
    const deep = redactSensitiveDeep({ tfn: SYNTHETIC_TFN, note: "hello", nested: { accountNumber: SYNTHETIC_ACCOUNT } });
    expect(deep.tfn).toBe(SENSITIVE_REDACTION_TOKEN);
    expect(deep.nested.accountNumber).toBe(SENSITIVE_REDACTION_TOKEN);
    expect(() => assertNoSecretsInPayload("chat", `Please use ${SYNTHETIC_TFN}`)).toThrow(/sensitive/);
    expect(() => assertNoSecretsInPayload("chat", "Shift swapped tomorrow")).not.toThrow();
  });
});

describe("live capture gate", () => {
  it("keeps live capture disabled", async () => {
    const { isLiveSensitiveCaptureEnabled, assertLiveCaptureAllowed, LIVE_SENSITIVE_CAPTURE_ENABLED, VaultError } =
      await import("@/lib/vault");
    expect(LIVE_SENSITIVE_CAPTURE_ENABLED).toBe(false);
    expect(isLiveSensitiveCaptureEnabled()).toBe(false);
    expect(() => assertLiveCaptureAllowed("ui")).toThrow(VaultError);
  });
});

vi.mock("@/config/env", () => ({
  env: {
    APP_DATA_MODE: "demo",
    VAULT_KEK_PROVIDER: "env",
    VAULT_KEK_BASE64: Buffer.alloc(32, 9).toString("base64"),
    VAULT_KEK_VERSION: "test:v1",
    VAULT_AWS_KMS_KEY_ID: undefined,
    VAULT_LIVE_CAPTURE: undefined,
  },
  integrations: { supabase: false },
}));

describe("vault key boundary", () => {
  it("resolves env KEK when configured", async () => {
    const { resolveKek, vaultKeyStatus } = await import("@/server/vault/keys");
    const resolved = resolveKek();
    expect(resolved.provider).toBe("env");
    expect(resolved.kek).toHaveLength(32);
    expect(vaultKeyStatus().ready).toBe(true);
  });

  it("fails clearly for aws_kms stub without inventing keys", async () => {
    const { env } = await import("@/config/env");
    const mutable = env as { VAULT_KEK_PROVIDER: string; VAULT_AWS_KMS_KEY_ID?: string };
    const prev = mutable.VAULT_KEK_PROVIDER;
    mutable.VAULT_KEK_PROVIDER = "aws_kms";
    mutable.VAULT_AWS_KMS_KEY_ID = "alias/matchbase-vault-test";
    const { resolveKek, VaultError } = await import("@/server/vault/keys").then(async (m) => ({
      resolveKek: m.resolveKek,
      VaultError: (await import("@/lib/vault")).VaultError,
    }));
    try {
      expect(() => resolveKek()).toThrow(VaultError);
      try {
        resolveKek();
      } catch (err) {
        expect((err as InstanceType<typeof VaultError>).code).toBe("KMS_PROVIDER_STUB");
      }
    } finally {
      mutable.VAULT_KEK_PROVIDER = prev;
      mutable.VAULT_AWS_KMS_KEY_ID = undefined;
    }
  });

  it("fails clearly when provider is none", async () => {
    const { env } = await import("@/config/env");
    const mutable = env as { VAULT_KEK_PROVIDER: string };
    const prev = mutable.VAULT_KEK_PROVIDER;
    mutable.VAULT_KEK_PROVIDER = "none";
    const { resolveKek } = await import("@/server/vault/keys");
    const { VaultError } = await import("@/lib/vault");
    try {
      expect(() => resolveKek()).toThrow(VaultError);
    } finally {
      mutable.VAULT_KEK_PROVIDER = prev;
    }
  });
});

describe("restricted vault read/write + audit", () => {
  beforeEach(async () => {
    const { resetMemoryVaultStore } = await import("@/server/vault/store");
    resetMemoryVaultStore();
    const { env } = await import("@/config/env");
    (env as { VAULT_KEK_PROVIDER: string }).VAULT_KEK_PROVIDER = "env";
  });

  it("writes synthetic secret, returns mask only, audits without plaintext", async () => {
    const { createMemoryVaultStore } = await import("@/server/vault/store");
    const { writeVaultSecret, readVaultSecret, getVaultMaskedStatus } = await import("@/server/vault/api");
    const store = createMemoryVaultStore();
    const actor = { userId: "usr_op", permissions: ["payroll:manage_data" as const] };

    const written = await writeVaultSecret({
      store,
      actor,
      orgId: "org_a",
      employeeId: "emp_a",
      kind: "tfn",
      plaintext: SYNTHETIC_TFN,
      purpose: "payroll_setup",
      allowSyntheticTestWrite: true,
      skipChangeVerification: true,
    });
    expect(written.status).toBe("written");
    if (written.status !== "written") throw new Error("expected written");
    expect(written.meta.masked).toBe("TFN •••••782");
    expect(JSON.stringify(written.meta)).not.toContain(SYNTHETIC_TFN);

    const masked = await getVaultMaskedStatus({
      store,
      actor: { userId: "usr_view", permissions: ["payroll:view"] },
      orgId: "org_a",
      employeeId: "emp_a",
      kind: "tfn",
    });
    expect(masked[0]?.masked).toBe("TFN •••••782");

    const denied = readVaultSecret({
      store,
      actor: { userId: "usr_view", permissions: ["payroll:view"] },
      orgId: "org_a",
      employeeId: "emp_a",
      kind: "tfn",
      purpose: "aba_export",
    });
    await expect(denied).rejects.toThrow(/denied/i);

    const plain = await readVaultSecret({
      store,
      actor: { userId: "usr_aba", permissions: ["payroll:export_aba"] },
      orgId: "org_a",
      employeeId: "emp_a",
      kind: "tfn",
      purpose: "aba_export",
    });
    expect(plain.plaintext).toBe(SYNTHETIC_TFN);

    const audit = await store.listAudit("org_a");
    expect(audit.length).toBeGreaterThanOrEqual(3);
    for (const ev of audit) {
      expect(ev.detail).not.toContain(SYNTHETIC_TFN);
      expect(JSON.stringify(ev)).not.toContain(SYNTHETIC_TFN);
    }
  });

  it("requires dual control when replacing an existing secret", async () => {
    const { createMemoryVaultStore } = await import("@/server/vault/store");
    const { writeVaultSecret, applyApprovedVaultChange, readVaultSecret } = await import("@/server/vault/api");
    const store = createMemoryVaultStore();
    const writer = { userId: "usr_op", permissions: ["payroll:manage_data" as const] };

    await writeVaultSecret({
      store,
      actor: writer,
      orgId: "org_a",
      employeeId: "emp_a",
      kind: "bank_account",
      plaintext: SYNTHETIC_ACCOUNT,
      bankBsb: SYNTHETIC_BSB,
      purpose: "payroll_setup",
      allowSyntheticTestWrite: true,
      skipChangeVerification: true,
    });

    const pending = await writeVaultSecret({
      store,
      actor: writer,
      orgId: "org_a",
      employeeId: "emp_a",
      kind: "bank_account",
      plaintext: "87654321",
      bankBsb: SYNTHETIC_BSB,
      purpose: "payroll_setup",
      allowSyntheticTestWrite: true,
    });
    expect(pending.status).toBe("pending_verification");
    if (pending.status !== "pending_verification") throw new Error("expected pending");

    await expect(
      applyApprovedVaultChange({
        store,
        actor: writer,
        changeId: pending.changeId,
      }),
    ).rejects.toThrow(/dual control/i);

    const approver = { userId: "usr_appr", permissions: ["payroll:approve" as const] };
    const applied = await applyApprovedVaultChange({
      store,
      actor: approver,
      changeId: pending.changeId,
    });
    expect(applied.masked).toContain("4321");

    const plain = await readVaultSecret({
      store,
      actor: { userId: "usr_aba", permissions: ["payroll:export_aba"] },
      orgId: "org_a",
      employeeId: "emp_a",
      kind: "bank_account",
      purpose: "aba_export",
    });
    expect(plain.plaintext).toBe("87654321");
  });

  it("refuses live write without synthetic bypass", async () => {
    const { createMemoryVaultStore } = await import("@/server/vault/store");
    const { writeVaultSecret } = await import("@/server/vault/api");
    const { VaultError } = await import("@/lib/vault");
    const store = createMemoryVaultStore();
    await expect(
      writeVaultSecret({
        store,
        actor: { userId: "usr_op", permissions: ["payroll:manage_data"] },
        orgId: "org_a",
        employeeId: "emp_a",
        kind: "tfn",
        plaintext: SYNTHETIC_TFN,
        purpose: "payroll_setup",
      }),
    ).rejects.toThrow(VaultError);
  });
});

describe("vault retention / evidence stubs", () => {
  beforeEach(async () => {
    const { env } = await import("@/config/env");
    (env as { VAULT_KEK_PROVIDER: string }).VAULT_KEK_PROVIDER = "env";
  });

  it("marks purge incomplete and stubs rotation/recovery", async () => {
    const { createMemoryVaultStore } = await import("@/server/vault/store");
    const { writeVaultSecret } = await import("@/server/vault/api");
    const { scheduleVaultPurge, rotateVaultKeys, recoverVaultFromBackup } = await import("@/server/vault/retention");
    const { VaultError } = await import("@/lib/vault");
    const store = createMemoryVaultStore();
    const actor = { userId: "usr_op", permissions: ["payroll:manage_data" as const, "settings:manage" as const] };

    await writeVaultSecret({
      store,
      actor,
      orgId: "org_a",
      employeeId: "emp_a",
      kind: "super_member",
      plaintext: SYNTHETIC_SUPER,
      purpose: "payroll_setup",
      allowSyntheticTestWrite: true,
      skipChangeVerification: true,
    });

    const purge = await scheduleVaultPurge({
      store,
      actor,
      orgId: "org_a",
      employeeId: "emp_a",
      kind: "super_member",
    });
    expect(purge.incomplete).toBe(true);
    expect(purge.code).toBe("RETENTION_STUB");
    const item = await store.getItem("org_a", "emp_a", "super_member");
    expect(item?.status).toBe("scheduled_purge");

    await expect(rotateVaultKeys({ store, actor, orgId: "org_a" })).rejects.toThrow(VaultError);
    await expect(
      recoverVaultFromBackup({ store, actor, orgId: "org_a", backupRef: "backup://none" }),
    ).rejects.toThrow(VaultError);
  });

  it("encrypts and reads private evidence bytes", async () => {
    const { createMemoryVaultStore } = await import("@/server/vault/store");
    const { writeVaultEvidence, readVaultEvidence } = await import("@/server/vault/evidence");
    const store = createMemoryVaultStore();
    const actor = { userId: "usr_op", permissions: ["payroll:manage_data" as const] };
    const bytes = Buffer.from("%PDF-synthetic-evidence");

    const rec = await writeVaultEvidence({
      store,
      actor,
      orgId: "org_a",
      employeeId: "emp_a",
      docType: "tax_declaration",
      fileName: "tfn-declaration.pdf",
      mimeType: "application/pdf",
      bytes,
      purpose: "payroll_setup",
      allowSyntheticTestWrite: true,
    });
    expect(rec.envelope).toBeTruthy();
    expect(rec.storageKey).toContain("vault-evidence");

    const read = await readVaultEvidence({
      store,
      actor: { userId: "usr_op", permissions: ["payroll:manage_data"] },
      orgId: "org_a",
      evidenceId: rec.id,
      purpose: "payroll_setup",
    });
    expect(read.bytes.equals(bytes)).toBe(true);
  });
});
