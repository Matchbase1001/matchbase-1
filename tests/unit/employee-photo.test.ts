import { describe, expect, it } from "vitest";
import { employeePhotoSrcs, findLinkedCandidate, photoSrcByPersonId } from "@/lib/workforce/employee-photo";

const people = [
  { id: "cand_sam", userId: "usr_sam", email: "jonah.kim@example.demo", photo: { uploadedAt: "2026-10-29T04:01:10.272Z" } },
  { id: "cand_other", email: "ava@example.demo" },
];

describe("employee profile photos", () => {
  it("finds the profile by candidate, user, then email", () => {
    expect(findLinkedCandidate(people, { candidateId: "cand_sam" })?.id).toBe("cand_sam");
    expect(findLinkedCandidate(people, { userId: "usr_sam" })?.id).toBe("cand_sam");
    expect(findLinkedCandidate(people, { email: "Jonah.Kim@example.demo" })?.id).toBe("cand_sam");
    expect(findLinkedCandidate(people, { email: "" })).toBeUndefined();
  });

  it("builds a photo URL only when a photo exists", () => {
    const srcs = employeePhotoSrcs(
      [
        { id: "emp_jonah", candidateId: "cand_sam", email: "jonah.kim@example.demo" },
        { id: "emp_ava", candidateId: "cand_other", email: "ava@example.demo" },
      ],
      people,
    );
    expect(srcs.emp_jonah).toBe("/employer/employees/emp_jonah/photo?v=2026-10-29T04%3A01%3A10.272Z");
    expect(srcs.emp_ava).toBeUndefined();
  });

  it("keys the same photo by employee id and login user id", () => {
    const srcs = photoSrcByPersonId(
      [{ id: "emp_jonah", userId: "usr_sam" }],
      { emp_jonah: "/employer/employees/emp_jonah/photo?v=1" },
    );
    expect(srcs.emp_jonah).toBe("/employer/employees/emp_jonah/photo?v=1");
    expect(srcs.usr_sam).toBe("/employer/employees/emp_jonah/photo?v=1");
  });
});