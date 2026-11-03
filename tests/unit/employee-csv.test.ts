import { describe, expect, it } from "vitest";
import {
  employeeImportReadyForCommit,
  suggestEmployeeMapping,
  validateEmployeeRows,
  type ExistingEmployeeIndex,
} from "@/lib/workforce/employee-csv";

function emptyIndex(over: Partial<ExistingEmployeeIndex> = {}): ExistingEmployeeIndex {
  return {
    byEmail: new Map(),
    byUserId: new Map(),
    emailToUserId: new Map(),
    ...over,
  };
}

describe("employee CSV validation", () => {
  it("suggests mapping from common headers", () => {
    const mapping = suggestEmployeeMapping(["Full name", "Email", "Job title", "Mobile"]);
    expect(mapping.fullName).toBe("Full name");
    expect(mapping.email).toBe("Email");
    expect(mapping.roleTitle).toBe("Job title");
    expect(mapping.mobile).toBe("Mobile");
  });

  it("rejects invalid emails and missing required columns", () => {
    const bad = validateEmployeeRows(
      [{ Name: "Alex", Email: "not-an-email" }],
      { fullName: "Name", email: "Email" },
      emptyIndex(),
    );
    expect(bad[0]!.ok).toBe(false);
    expect(bad[0]!.errors.join(" ")).toMatch(/email/i);

    const unmapped = validateEmployeeRows([{ Name: "Alex" }], {}, emptyIndex());
    expect(unmapped[0]!.ok).toBe(false);
    expect(unmapped[0]!.errors[0]).toMatch(/Map required/);
  });

  it("detects duplicate emails within the file", () => {
    const mapping = { fullName: "Name", email: "Email" };
    const rows = [
      { Name: "Alex", Email: "a@example.com" },
      { Name: "Alex 2", Email: "a@example.com" },
    ];
    const results = validateEmployeeRows(rows, mapping, emptyIndex());
    expect(results[0]!.ok).toBe(true);
    expect(results[1]!.ok).toBe(false);
    expect(results[1]!.duplicateOf).toBe("file");
  });

  it("detects existing org duplicates by email or userId and supports update policy", () => {
    const mapping = { fullName: "Name", email: "Email" };
    const index = emptyIndex({
      byEmail: new Map([["a@example.com", "emp_1"]]),
      emailToUserId: new Map([["b@example.com", "usr_b"]]),
      byUserId: new Map([["usr_b", "emp_2"]]),
    });

    const skip = validateEmployeeRows(
      [
        { Name: "Alex", Email: "a@example.com" },
        { Name: "Blake", Email: "b@example.com" },
      ],
      mapping,
      index,
      { updateExisting: false },
    );
    expect(skip.every((r) => !r.ok)).toBe(true);
    expect(skip[0]!.duplicateOf).toBe("existing");
    expect(skip[0]!.existingEmployeeId).toBe("emp_1");
    expect(skip[1]!.existingEmployeeId).toBe("emp_2");

    const update = validateEmployeeRows([{ Name: "Alex Updated", Email: "a@example.com" }], mapping, index, {
      updateExisting: true,
    });
    expect(update[0]!.ok).toBe(true);
    expect(update[0]!.policy).toBe("update");
    expect(update[0]!.existingEmployeeId).toBe("emp_1");
  });

  it("never treats permission-like columns as importable fields", () => {
    const mapping = suggestEmployeeMapping(["Full name", "Email", "teamAccess", "Admin"]);
    expect(mapping).not.toHaveProperty("teamAccess");
    expect(Object.keys(mapping)).toEqual(expect.arrayContaining(["fullName", "email"]));
  });

  it("gates all-or-nothing vs per-row commit readiness", () => {
    const mapping = { fullName: "Name", email: "Email" };
    const mixed = validateEmployeeRows(
      [
        { Name: "Ok", Email: "ok@example.com" },
        { Name: "Bad", Email: "nope" },
      ],
      mapping,
      emptyIndex(),
    );
    expect(employeeImportReadyForCommit(mixed, "all_or_nothing").ready).toBe(false);
    expect(employeeImportReadyForCommit(mixed, "per_row").ready).toBe(true);
  });
});
