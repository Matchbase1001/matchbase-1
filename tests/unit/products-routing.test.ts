import { describe, expect, it } from "vitest";
import {
  PRODUCT_HOME,
  PUBLIC_PRODUCT_PATH,
  isHiringPath,
  isTeamsManagePath,
  parseProductIntent,
  resolveSavedProductDestination,
} from "@/lib/products/routing";

describe("product routing", () => {
  it("keeps public marketing paths distinct from authenticated homes", () => {
    expect(PUBLIC_PRODUCT_PATH.hiring).toBe("/hiring");
    expect(PUBLIC_PRODUCT_PATH.teams).toBe("/teams");
    expect(PRODUCT_HOME.hiring).toBe("/app/hiring");
    expect(PRODUCT_HOME.teams).toBe("/app/teams");
    expect(PRODUCT_HOME.hiring).not.toBe(PUBLIC_PRODUCT_PATH.hiring);
  });

  it("treats /app/* as authenticated product paths, not public marketing", () => {
    expect(isHiringPath("/app/hiring")).toBe(true);
    expect(isTeamsManagePath("/app/teams")).toBe(true);
    expect(isHiringPath("/hiring")).toBe(false);
    expect(isTeamsManagePath("/teams")).toBe(false);
  });

  it("restores only valid same-product destinations", () => {
    expect(resolveSavedProductDestination("hiring", "/employer/jobs/job_1")).toBe("/employer/jobs/job_1");
    expect(resolveSavedProductDestination("hiring", "/employer/payroll")).toBe(PRODUCT_HOME.hiring);
    expect(resolveSavedProductDestination("teams", "/employer/roster")).toBe("/employer/roster");
    expect(resolveSavedProductDestination("teams", "//evil.example")).toBe(PRODUCT_HOME.teams);
    expect(resolveSavedProductDestination("hiring", "https://evil.example")).toBe(PRODUCT_HOME.hiring);
  });

  it("parses public CTA product intent", () => {
    expect(parseProductIntent("hiring")).toBe("hiring");
    expect(parseProductIntent("teams")).toBe("teams");
    expect(parseProductIntent("both")).toBe("both");
    expect(parseProductIntent("payroll")).toBeNull();
  });
});
