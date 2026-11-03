import "server-only";

import type { Permission } from "@/lib/access/permissions";
import {
  resolveRecordEnquiry,
  type EnquiryAbout,
  type EnquiryActor,
  type RecordEnquiryResult,
} from "@/lib/workforce/record-enquiry";
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";

/**
 * Load an authorised record-enquiry subject for Messages.
 * Demo store today; production workforce adapters do not yet expose team chat,
 * so enquiry resolution stays on the same demo graph as TeamSection.
 */
export function loadAuthorisedRecordEnquiry(args: {
  actorUserId: string;
  side: "employer" | "employee";
  orgId?: string;
  permissions: readonly Permission[];
  isOrgMember: boolean;
  about?: string | null;
  aboutId?: string | null;
  employmentId?: string;
}): RecordEnquiryResult {
  if (!args.about || !args.aboutId) {
    return { ok: false, reason: "invalid" };
  }

  // Team messaging + enquiry subjects are demo-backed. Avoid inventing a
  // production card when the chat pane itself is not wired.
  if (dataMode() !== "demo") {
    return { ok: false, reason: "not_found", about: args.about as EnquiryAbout, aboutId: args.aboutId };
  }

  const state = wf(db());
  const actor: EnquiryActor = {
    userId: args.actorUserId,
    side: args.side,
    orgId: args.orgId,
    permissions: args.permissions,
    isOrgMember: args.isOrgMember,
  };
  return resolveRecordEnquiry({
    state,
    actor,
    about: args.about,
    aboutId: args.aboutId,
    employmentId: args.employmentId,
  });
}
