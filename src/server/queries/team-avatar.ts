import { employeePhotoSrcs } from "@/lib/workforce/employee-photo";
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";

/** Profile photo for a team-chat member, when their linked profile has one. */
export function teamSenderAvatar(senderId: string): string | undefined {
  if (dataMode() !== "demo") return undefined;
  const employee = (db().employees ?? []).find((e) => e.id === senderId || e.userId === senderId);
  if (!employee) return undefined;
  return employeePhotoSrcs([employee], db().candidates ?? [])[employee.id];
}
