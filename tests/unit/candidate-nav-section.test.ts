import { describe, expect, it } from "vitest";
import { sectionForPath } from "@/components/shell/candidate-nav";

describe("sectionForPath", () => {
  it("maps employee routes to My Job", () => {
    expect(sectionForPath("/candidate/employee")).toBe("myjob");
    expect(sectionForPath("/candidate/employee", "view=pay")).toBe("myjob");
    expect(sectionForPath("/candidate/employee", "?view=more")).toBe("myjob");
  });

  it("maps team messages to My Job and hiring messages to Job Search", () => {
    expect(sectionForPath("/candidate/messages", "view=team")).toBe("myjob");
    expect(sectionForPath("/candidate/messages", "view=hiring")).toBe("jobsearch");
    expect(sectionForPath("/candidate/messages")).toBe("jobsearch");
  });

  it("maps notification section query", () => {
    expect(sectionForPath("/candidate/notifications", "section=my_job")).toBe("myjob");
    expect(sectionForPath("/candidate/notifications", "section=job_search")).toBe("jobsearch");
  });

  it("keeps job search destinations in Job Search", () => {
    expect(sectionForPath("/candidate/dashboard")).toBe("jobsearch");
    expect(sectionForPath("/candidate/jobs")).toBe("jobsearch");
    expect(sectionForPath("/candidate/profile")).toBe("jobsearch");
  });

  it("keeps Settings and Privacy on the current product", () => {
    expect(sectionForPath("/candidate/settings")).toBe("jobsearch");
    expect(sectionForPath("/candidate/privacy", "", "hiring")).toBe("jobsearch");
    expect(sectionForPath("/candidate/settings", "", "teams")).toBe("myjob");
    expect(sectionForPath("/candidate/privacy", "", "teams")).toBe("myjob");
    expect(sectionForPath("/candidate/profile", "", "teams")).toBe("jobsearch");
  });
});
