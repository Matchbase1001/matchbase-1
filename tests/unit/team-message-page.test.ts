import { describe, expect, it } from "vitest";
import { sliceTeamMessages, TEAM_MESSAGE_PAGE } from "@/server/services/team-chat";

function msgs(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    id: `msg_${i + 1}`,
    senderUserId: "u1",
    body: `m${i + 1}`,
    at: `2026-11-01T${String(i).padStart(2, "0")}:00:00.000Z`,
  }));
}

describe("sliceTeamMessages", () => {
  it("returns the newest page and reports earlier history", () => {
    const all = msgs(120);
    const { page, hasEarlier } = sliceTeamMessages(all);
    expect(page).toHaveLength(TEAM_MESSAGE_PAGE);
    expect(page[0]?.id).toBe("msg_71");
    expect(page[page.length - 1]?.id).toBe("msg_120");
    expect(hasEarlier).toBe(true);
  });

  it("loads an older page before a known message id", () => {
    const all = msgs(120);
    const { page, hasEarlier } = sliceTeamMessages(all, { beforeMessageId: "msg_71" });
    expect(page).toHaveLength(TEAM_MESSAGE_PAGE);
    expect(page[0]?.id).toBe("msg_21");
    expect(page[page.length - 1]?.id).toBe("msg_70");
    expect(hasEarlier).toBe(true);
  });

  it("reports no earlier page at the start of history", () => {
    const all = msgs(30);
    const first = sliceTeamMessages(all);
    expect(first.page).toHaveLength(30);
    expect(first.hasEarlier).toBe(false);

    const older = sliceTeamMessages(all, { beforeMessageId: first.page[0]!.id });
    expect(older.page).toHaveLength(0);
    expect(older.hasEarlier).toBe(false);
  });
});
