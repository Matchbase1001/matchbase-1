import { describe, expect, it } from "vitest";
import { coversSlot, emptyAvailability, fullyAvailableWeek, isAllDay, isFullyAvailable, sanitizeAvailability } from "@/lib/domain/time";
import { deleteStoredDocument, storeQualificationEvidence } from "@/server/services/storage";
import { availability, hm } from "./fixtures";

describe("available all day", () => {
  it("covers every shift on that day", () => {
    const day = { status: "available" as const, blocks: [{ start: 0, end: 1440 }] };
    expect(isAllDay(day)).toBe(true);
    const av = availability({ sat: day });
    expect(coversSlot(av, { day: "sat", start: hm(18), end: hm(23) }).status).toBe("available");
  });

  it("keeps a midnight-to-midnight block when availability is saved", () => {
    const raw = emptyAvailability("Australia/Sydney");
    raw.days.mon = { status: "available", blocks: [{ start: 0, end: 1440 }] };
    const clean = sanitizeAvailability(raw);
    expect(clean?.days.mon).toEqual({ status: "available", blocks: [{ start: 0, end: 1440 }] });
    expect(clean && isAllDay(clean.days.mon)).toBe(true);
  });

  it("does not treat a normal shift as all day", () => {
    expect(isAllDay({ status: "available", blocks: [{ start: hm(9), end: hm(17) }] })).toBe(false);
  });

  it("marks every day available all day and keeps the rest of the schedule", () => {
    const raw = emptyAvailability("Australia/Sydney");
    raw.minWeeklyHours = 10;
    raw.maxWeeklyHours = 30;
    raw.exceptions = [{ date: "2026-12-28", note: "Away", kind: "unavailable" }];
    const next = fullyAvailableWeek(raw);
    expect(isFullyAvailable(next)).toBe(true);
    expect(next.timezone).toBe("Australia/Sydney");
    expect(next.minWeeklyHours).toBe(10);
    expect(next.maxWeeklyHours).toBe(30);
    expect(next.exceptions).toEqual(raw.exceptions);
    expect(isFullyAvailable(raw)).toBe(false);
  });
});

describe("qualification documentation", () => {
  it("stores a PDF or a screenshot and rejects other files", async () => {
    const pdf = new File([Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d])], "rsa.pdf", { type: "application/pdf" });
    const png = new File([Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], "rsa.png", { type: "image/png" });
    const text = new File([new TextEncoder().encode("not a certificate")], "notes.txt", { type: "text/plain" });

    const storedPdf = await storeQualificationEvidence(pdf, "cand_test");
    const storedPng = await storeQualificationEvidence(png, "cand_test");
    expect(storedPdf).toMatchObject({ mimeType: "application/pdf", fileName: "rsa.pdf" });
    expect(storedPdf.storageKey).toMatch(/^cand_test\/qual_[\w]+\.pdf$/);
    expect(storedPng.mimeType).toBe("image/png");

    await expect(storeQualificationEvidence(text, "cand_test")).rejects.toThrow(/PDF or a screenshot/);
    deleteStoredDocument(storedPdf.storageKey);
    deleteStoredDocument(storedPng.storageKey);
  });
});
