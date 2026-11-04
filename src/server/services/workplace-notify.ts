import "server-only";
import type { Employee } from "@/lib/domain/workforce";
import type { EmitNotificationInput } from "@/lib/notifications/types";
import { dataMode } from "@/server/db";
import { wf } from "@/server/services/workforce";
import {
  emitNotification,
  emitOrgMemberNotifications,
  recordAuditEvent,
  resolveNotificationSource,
} from "@/server/services/notifications";
import type { EmitOrgMembersInput, RecordAuditInput } from "@/lib/notifications/types";

/** Resolve the linked user for an employment (demo may look up via candidate). */
export function resolveEmployeeUserId(employee: Employee): string | undefined {
  if (employee.userId) return employee.userId;
  if (dataMode() !== "demo") return undefined;
  const state = wf();
  return employee.candidateId
    ? state.candidates.find((c) => c.id === employee.candidateId)?.userId
    : undefined;
}

export async function emitEmployeeNotification(
  employee: Employee,
  entry: Omit<EmitNotificationInput, "userId">,
) {
  const userId = resolveEmployeeUserId(employee);
  if (!userId) return null;
  return emitNotification({
    ...entry,
    userId,
    orgId: entry.orgId ?? employee.orgId,
    section: entry.section ?? "my_job",
  });
}

export async function emitWorkplaceOrgNotify(input: EmitOrgMembersInput) {
  return emitOrgMemberNotifications(input);
}

export async function recordWorkplaceAudit(entry: RecordAuditInput) {
  return recordAuditEvent(entry);
}

export async function clearWorkplaceNotificationSource(sourceKey: string) {
  return resolveNotificationSource(sourceKey);
}
