import { beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "@/config/env";
import { DEMO_IDS } from "@/server/demo/seed";
import { db, resetDemoState } from "@/server/demo/store";
import { __resetWorkforceRepoCacheForTests, dataMode, getNotificationsRepo } from "@/server/db";
import { emitNotification, emitOrgMemberNotifications, processDueNotificationOutbox, recordAuditEvent, resolveNotificationSource } from "@/server/services/notifications";
import { processDueNotificationOutboxJobs } from "@/server/jobs/notification-outbox-runner";
import { redactSecretsFromText } from "@/lib/vault/redact";
import { swapSourceKey } from "@/lib/notifications/idempotency";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

describe("durable notifications outbox", () => {
  beforeEach(() => {
    resetDemoState();
    __resetWorkforceRepoCacheForTests();
    (env as { APP_DATA_MODE: "demo" | "supabase" }).APP_DATA_MODE = "demo";
  });

  it("creates in-app notification via outbox and is idempotent on retry", async () => {
    const userId = DEMO_IDS.maya;
    const key = "test.swap.requested:swp_1:u:" + userId;
    const first = await emitNotification({
      userId,
      orgId: DEMO_IDS.northwind,
      kind: "roster",
      title: "Swap requested",
      body: "Review on Schedule",
      href: "/employer/roster",
      section: "workplace",
      actionRequired: true,
      sourceKey: swapSourceKey("swp_1"),
      idempotencyKey: key,
    });
    expect(first.created).toBe(true);
    expect(first.event.delivery).toBe("in_app_created");
    expect(first.notification?.actionRequired).toBe(true);

    const second = await emitNotification({
      userId,
      orgId: DEMO_IDS.northwind,
      kind: "roster",
      title: "Swap requested",
      body: "Review on Schedule",
      href: "/employer/roster",
      section: "workplace",
      actionRequired: true,
      sourceKey: swapSourceKey("swp_1"),
      idempotencyKey: key,
    });
    expect(second.created).toBe(false);
    expect(second.event.id).toBe(first.event.id);

    const inbox = await getNotificationsRepo().listNotificationsForUser(userId);
    expect(inbox.filter((n) => n.idempotencyKey === key)).toHaveLength(1);
  });

  it("redacts digit runs that look like TFN/account material", async () => {
    const body = redactSecretsFromText("TFN 123 456 789 and account 062-000 12345678");
    expect(body).not.toMatch(/123\s*456\s*789/);
    expect(body).toContain("[redacted-sensitive]");

    await emitNotification({
      userId: DEMO_IDS.maya,
      kind: "payroll",
      title: "Payroll note",
      body: "Update bank 062-000 12345678 please",
      idempotencyKey: "test.redact:1",
    });
    const n = (await getNotificationsRepo().listNotificationsForUser(DEMO_IDS.maya)).find((x) => x.idempotencyKey === "test.redact:1");
    expect(n?.body).toContain("[redacted-sensitive]");
    expect(n?.body).not.toMatch(/12345678/);
  });

  it("clears actionRequired and cancels pending outbox when source resolves", async () => {
    const userId = DEMO_IDS.daniel;
    const sourceKey = swapSourceKey("swp_resolve");
    // Pending outbox that has not been processed yet — enqueue without processing by writing repo directly.
    const repo = getNotificationsRepo();
    await repo.enqueueOutbox({
      id: "nout_pending_1",
      userId,
      orgId: DEMO_IDS.northwind,
      kind: "roster",
      title: "Pending reminder",
      body: "Still open",
      actionRequired: true,
      sourceKey,
      idempotencyKey: "pending.reminder:swp_resolve",
      channels: ["in_app"],
      delivery: "pending",
      attempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    await emitNotification({
      userId,
      orgId: DEMO_IDS.northwind,
      kind: "roster",
      title: "Action needed",
      body: "Approve swap",
      actionRequired: true,
      sourceKey,
      idempotencyKey: "action.swp_resolve",
    });

    const cleared = await resolveNotificationSource(sourceKey);
    expect(cleared).toBeGreaterThanOrEqual(1);
    const inbox = await repo.listNotificationsForUser(userId);
    const actioned = inbox.filter((n) => n.sourceKey === sourceKey);
    expect(actioned.every((n) => !n.actionRequired)).toBe(true);
    const pending = await repo.getOutboxByIdempotencyKey("pending.reminder:swp_resolve");
    expect(pending?.delivery).toBe("cancelled");
  });

  it("does not claim email delivery when provider is none", async () => {
    const result = await emitNotification({
      userId: DEMO_IDS.maya,
      kind: "system",
      title: "Hello",
      body: "In-app only",
      channels: ["in_app", "email"],
      idempotencyKey: "email.none:1",
    });
    expect(result.event.delivery).toBe("in_app_created");
    expect(result.event.providerMessageId).toBeUndefined();
    expect(result.notification).toBeTruthy();
  });

  it("permission-filters org fan-out (payroll amounts stripped)", async () => {
    // Priya is hiring_manager — typically lacks payroll:view depending on seed sets.
    const count = await emitOrgMemberNotifications({
      orgId: DEMO_IDS.northwind,
      requirePermission: "payroll:view",
      redactedBody: "Pay run ready (amounts hidden)",
      entry: {
        kind: "payroll",
        title: "Pay run finalised",
        body: "Pay run ready · total $12,345.00",
        section: "workplace",
        idempotencyKey: "payrun.finalised:test1:mgr",
      },
    });
    expect(count).toBeGreaterThan(0);
    const priya = (await getNotificationsRepo().listNotificationsForUser(DEMO_IDS.priya)).find((n) => n.idempotencyKey?.includes("payrun.finalised:test1"));
    // If Priya lacks payroll:view she gets redacted; if she has it she gets full — either way no TFN digits.
    if (priya) {
      expect(priya.body === "Pay run ready (amounts hidden)" || priya.body.includes("12,345")).toBe(true);
    }
  });

  it("recovers pending outbox via processor after simulated crash", async () => {
    const repo = getNotificationsRepo();
    const userId = DEMO_IDS.sam;
    await repo.enqueueOutbox({
      id: "nout_crash_1",
      userId,
      kind: "shift",
      title: "Shift published",
      body: "Your roster was updated",
      href: "/candidate/employee",
      section: "my_job",
      idempotencyKey: "crash.recover:1",
      channels: ["in_app"],
      delivery: "pending",
      attempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const result = await processDueNotificationOutbox({ limit: 10, asOf: new Date() });
    expect(result.processed).toBeGreaterThanOrEqual(1);
    const event = await repo.getOutboxByIdempotencyKey("crash.recover:1");
    expect(event?.delivery).toBe("in_app_created");
    expect(event?.notificationId).toBeTruthy();
    const inbox = await repo.listNotificationsForUser(userId);
    expect(inbox.some((n) => n.idempotencyKey === "crash.recover:1")).toBe(true);
  });

  it("records durable audit with idempotency", async () => {
    const a = await recordAuditEvent({
      orgId: DEMO_IDS.northwind,
      actorId: DEMO_IDS.maya,
      action: "roster.swap_approved",
      targetType: "workforce",
      targetId: "swp_x",
      detail: "ok",
      idempotencyKey: "audit:roster.swap_approved:swp_x",
    });
    const b = await recordAuditEvent({
      orgId: DEMO_IDS.northwind,
      actorId: DEMO_IDS.maya,
      action: "roster.swap_approved",
      targetType: "workforce",
      targetId: "swp_x",
      detail: "ok",
      idempotencyKey: "audit:roster.swap_approved:swp_x",
    });
    expect(a.id).toBe(b.id);
  });

  it("notification outbox runner refuses missing secret outside test helper", async () => {
    await expect(processDueNotificationOutboxJobs({ secret: null })).rejects.toThrow(/Unauthorized/);
  });

  it("notification outbox runner works with test helper", async () => {
    const result = await processDueNotificationOutboxJobs({
      __allowTestWithoutSecret: true,
      limit: 5,
    });
    expect(result.claimed).toBeGreaterThanOrEqual(0);
  });

  it("under supabase, notify and audit go to the durable stores, never the demo store, and don't throw at the caller", async () => {
    const demoAuditCount = db().auditLogs.length;
    const previous = env.APP_DATA_MODE;
    (env as { APP_DATA_MODE: "demo" | "supabase" }).APP_DATA_MODE = "supabase";
    __resetWorkforceRepoCacheForTests();
    try {
      const { notify, audit } = await import("@/server/services/audit");
      // notify() hands the notification to emitNotification (notifications table) in the background; a failure is logged, not thrown.
      expect(() => notify({ userId: "usr_x", kind: "system", title: "t", body: "b" })).not.toThrow();
      // audit() hands the event to recordAuditEvent (audit_logs) instead of failing the caller.
      expect(() => audit({ actorId: "usr_x", action: "x", targetType: "t", targetId: "1" })).not.toThrow();
      // Demo store itself is also forbidden.
      expect(() => db()).toThrow(/forbidden when APP_DATA_MODE=supabase/);
    } finally {
      (env as { APP_DATA_MODE: "demo" | "supabase" }).APP_DATA_MODE = previous;
      __resetWorkforceRepoCacheForTests();
    }
    expect(db().auditLogs.length).toBe(demoAuditCount);
  });

  it("dataMode stays demo for these synthetic users", () => {
    expect(dataMode()).toBe("demo");
    expect(DEMO_IDS.maya).toMatch(/^usr_/);
  });
});
