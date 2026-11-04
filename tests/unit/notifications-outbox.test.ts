import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import { createDemoNotificationsRepo } from "@/server/db/demo-notifications-repo";
import {
  emitNotification,
  resolveNotificationSource,
} from "@/server/services/notifications";
import type { NotificationOutboxEvent } from "@/lib/notifications/types";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const state = () => db() as DemoState;

function baseOutbox(overrides: Partial<NotificationOutboxEvent> = {}): NotificationOutboxEvent {
  const at = new Date().toISOString();
  return {
    id: "nout_test_1",
    orgId: "org_northwind",
    userId: "usr_maya",
    kind: "roster",
    title: "Swap requested",
    body: "Review on Schedule",
    href: "/employer/roster",
    section: "workplace",
    actionRequired: true,
    sourceKey: "swap:swp_1",
    idempotencyKey: "swap.requested:swp_1:mgr:u:usr_maya",
    channels: ["in_app"],
    delivery: "pending",
    attempts: 0,
    createdAt: at,
    updatedAt: at,
    ...overrides,
  };
}

beforeEach(() => {
  const s = state();
  s.notifications = [];
  s.notificationOutbox = [];
  s.auditLogs = [];
});

describe("demo notifications repo enqueueOutbox idempotency", () => {
  it("returns the existing row on duplicate idempotencyKey", async () => {
    const repo = createDemoNotificationsRepo();
    const draft = baseOutbox();
    const first = await repo.enqueueOutbox(draft);
    expect(first.created).toBe(true);

    const second = await repo.enqueueOutbox({
      ...baseOutbox({ id: "nout_test_2", title: "Different title" }),
    });
    expect(second.created).toBe(false);
    expect(second.event.id).toBe(first.event.id);
    expect(second.event.title).toBe("Swap requested");
    expect(state().notificationOutbox).toHaveLength(1);
  });
});

describe("demo notifications repo resolveSource", () => {
  it("clears actionRequired and cancels pending outbox for the source", async () => {
    const repo = createDemoNotificationsRepo();
    const sourceKey = "leave:leave_1";
    await repo.insertNotification({
      id: "ntf_1",
      userId: "usr_maya",
      kind: "employment",
      title: "Leave requested",
      body: "annual",
      section: "workplace",
      actionRequired: true,
      sourceKey,
      createdAt: new Date().toISOString(),
    });
    await repo.insertNotification({
      id: "ntf_other",
      userId: "usr_maya",
      kind: "employment",
      title: "Other",
      body: "keep",
      section: "workplace",
      actionRequired: true,
      sourceKey: "leave:other",
      createdAt: new Date().toISOString(),
    });
    await repo.enqueueOutbox(
      baseOutbox({
        id: "nout_pending",
        sourceKey,
        idempotencyKey: "leave.requested:leave_1:mgr:u:usr_maya",
        delivery: "pending",
      }),
    );
    await repo.enqueueOutbox(
      baseOutbox({
        id: "nout_done",
        sourceKey,
        idempotencyKey: "leave.requested:leave_1:done",
        delivery: "in_app_created",
      }),
    );

    const cleared = await repo.resolveSource(sourceKey);
    expect(cleared).toBe(1);
    expect(state().notifications.find((n) => n.id === "ntf_1")?.actionRequired).toBe(false);
    expect(state().notifications.find((n) => n.id === "ntf_other")?.actionRequired).toBe(true);
    expect(state().notificationOutbox?.find((e) => e.id === "nout_pending")?.delivery).toBe("cancelled");
    expect(state().notificationOutbox?.find((e) => e.id === "nout_done")?.delivery).toBe("in_app_created");
  });
});

describe("emitNotification (demo)", () => {
  it("is idempotent on idempotencyKey and creates one in-app row", async () => {
    const first = await emitNotification({
      userId: "usr_sam",
      orgId: "org_northwind",
      kind: "roster",
      title: "Extra hours requested",
      body: "Barista · Main",
      href: "/employer/roster",
      section: "workplace",
      actionRequired: true,
      sourceKey: "extra_hours:xhr_1",
      idempotencyKey: "extra_hours.requested:xhr_1:mgr:u:usr_sam",
    });
    expect(first.created).toBe(true);
    expect(first.event.delivery).toBe("in_app_created");
    expect(first.notification?.id).toBeTruthy();

    const second = await emitNotification({
      userId: "usr_sam",
      orgId: "org_northwind",
      kind: "roster",
      title: "Extra hours requested (retry)",
      body: "should not create again",
      href: "/employer/roster",
      section: "workplace",
      actionRequired: true,
      sourceKey: "extra_hours:xhr_1",
      idempotencyKey: "extra_hours.requested:xhr_1:mgr:u:usr_sam",
    });
    expect(second.created).toBe(false);
    expect(second.event.id).toBe(first.event.id);
    expect(state().notifications.filter((n) => n.idempotencyKey === first.event.idempotencyKey)).toHaveLength(1);
  });

  it("redacts TFN-shaped digits in title and body", async () => {
    const result = await emitNotification({
      userId: "usr_sam",
      orgId: "org_northwind",
      kind: "system",
      title: "TFN 123 456 789 on file",
      body: "Account 062-000 12345678 must not leak",
      href: "/employer/notifications",
      section: "workplace",
      idempotencyKey: "redact.test:1",
    });
    expect(result.event.title).toContain("[redacted-sensitive]");
    expect(result.event.body).toContain("[redacted-sensitive]");
    expect(result.notification?.body).toContain("[redacted-sensitive]");
    expect(result.notification?.body).not.toMatch(/12345678/);
  });

  it("never claims email delivery when email channel is requested without a provider", async () => {
    const result = await emitNotification({
      userId: "usr_sam",
      orgId: "org_northwind",
      kind: "system",
      title: "Hello",
      body: "World",
      idempotencyKey: "email.blocked:1",
      channels: ["in_app", "email"],
    });
    expect(result.event.delivery).toBe("in_app_created");
    expect(result.event.lastError).toMatch(/EMAIL_PROVIDER|not wired|not configured/i);
    expect(result.event.delivery).not.toBe("provider_accepted");
  });
});

describe("resolveNotificationSource", () => {
  it("clears obsolete action-required reminders when the source resolves", async () => {
    const sourceKey = "swap:swp_resolve";
    await emitNotification({
      userId: "usr_maya",
      orgId: "org_northwind",
      kind: "roster",
      title: "Swap needs approval",
      body: "Open Schedule",
      actionRequired: true,
      sourceKey,
      idempotencyKey: "swap.requested:swp_resolve:mgr:u:usr_maya",
    });
    expect(state().notifications[0]?.actionRequired).toBe(true);

    const cleared = await resolveNotificationSource(sourceKey);
    expect(cleared).toBe(1);
    expect(state().notifications[0]?.actionRequired).toBe(false);
  });
});
