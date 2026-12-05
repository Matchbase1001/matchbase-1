import { describe, expect, it } from "vitest";
import { availabilityCompletion, profileCompletion } from "@/lib/beta/completion";
import { emptyAvailability } from "@/lib/domain/time";
import type { Candidate } from "@/lib/domain/types";

const blank = {
  headline: "",
  summary: "",
  skills: [],
  experience: [],
  qualifications: [],
} as Pick<Candidate, "headline" | "summary" | "skills" | "experience" | "qualifications" | "education">;

describe("beta completion", () => {
  it("starts empty profiles and availability as not started", () => {
    expect(profileCompletion(blank)).toBe("not_started");
    expect(availabilityCompletion(emptyAvailability())).toBe("not_started");
  });

  it("treats one saved profile section as in progress and two as completed", () => {
    expect(profileCompletion({ ...blank, skills: ["Barista"] })).toBe("in_progress");
    expect(profileCompletion({ ...blank, skills: ["Barista"], headline: "Kitchen hand" })).toBe("completed");
  });

  it("completes availability when a day is saved as available", () => {
    const availability = emptyAvailability();
    availability.days.mon = { status: "available", blocks: [{ start: 9 * 60, end: 17 * 60 }] };
    expect(availabilityCompletion(availability)).toBe("completed");
  });
});
