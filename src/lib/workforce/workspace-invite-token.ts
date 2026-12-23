import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export interface WorkspaceInviteTokenPayload {
  v: 1;
  orgId: string;
  orgName: string;
  workplaceId: string;
  workplaceLabel: string;
  roleTitle: string;
  message: string;
  sentBy: string;
  createdAt: string;
}

function secret() {
  return process.env.SESSION_SECRET || "matchbase-local-dev-session-secret-change-me";
}

function sign(body: string) {
  return createHmac("sha256", secret()).update(body).digest("base64url");
}

export function newWorkspaceInviteToken(): string {
  let token = "";
  while (token.length < 10) {
    token += randomBytes(8).toString("base64url").replace(/[^A-Za-z0-9]/g, "");
  }
  return token.slice(0, 10);
}

export function encodeWorkspaceInviteToken(payload: WorkspaceInviteTokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `w1.${body}.${sign(body)}`;
}

export function decodeWorkspaceInviteToken(token: string): WorkspaceInviteTokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "w1" || !parts[1] || !parts[2]) return null;
  const expected = Buffer.from(sign(parts[1]));
  const actual = Buffer.from(parts[2]);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString()) as WorkspaceInviteTokenPayload;
    if (payload.v !== 1 || !payload.orgId || !payload.workplaceId || !payload.workplaceLabel) return null;
    return payload;
  } catch {
    return null;
  }
}
