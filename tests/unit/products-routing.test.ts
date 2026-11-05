import { describe, expect, it } from "vitest";
import {
  PRODUCT_HOME,
  PUBLIC_PRODUCT_PATH,
  JOB_SEARCH_HOME,
  TEAMS_LOCKED_HREF,
  TEAMS_MANAGE_HOME,
  TEAMS_MY_WORK_HOME,
  candidateProductDestination,
  hasActiveTeamMembership,
  isHiringPath,
  isTeamsManagePath,
  parseProductIntent,
  productLastPathStorageKey,
  redirectEmployerAwayFromCandidateShell,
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

  it("scopes remembered product paths to the signed-in person", () => {
    expect(productLastPathStorageKey("teams", "usr_andy")).toBe("mf-product-last-teams:usr_andy");
    expect(productLastPathStorageKey("teams", "usr_sam")).not.toBe(productLastPathStorageKey("teams", "usr_andy"));
  });

  it("sends an owner with no job out of the candidate shell", () => {
    expect(
      redirectEmployerAwayFromCandidateShell({
        hasLiveEmployment: false,
        candidateId: undefined,
        hasEmployerContext: true,
        canManageTeams: true,
        canAccessHiring: true,
      }),
    ).toBe(TEAMS_MANAGE_HOME);
    expect(
      redirectEmployerAwayFromCandidateShell({
        hasLiveEmployment: true,
        hasEmployerContext: true,
        canManageTeams: true,
        canAccessHiring: true,
      }),
    ).toBeNull();
    expect(
      redirectEmployerAwayFromCandidateShell({
        hasLiveEmployment: false,
        candidateId: "cand_jonah",
        hasEmployerContext: false,
        canManageTeams: false,
        canAccessHiring: false,
      }),
    ).toBeNull();
  });

  it("unlocks candidate Teams only for an active team membership", () => {
    expect(hasActiveTeamMembership([])).toBe(false);
    expect(hasActiveTeamMembership(["pending", "onboarding"])).toBe(false);
    expect(hasActiveTeamMembership(["ended"])).toBe(false);
    expect(hasActiveTeamMembership(["onboarding", "active"])).toBe(true);
  });

  it("restores candidate Hiring and My work without opening employer products", () => {
    expect(candidateProductDestination("hiring", null)).toBe(JOB_SEARCH_HOME);
    expect(candidateProductDestination("hiring", "/candidate/jobs")).toBe("/candidate/jobs");
    expect(candidateProductDestination("hiring", "/employer/jobs")).toBe(JOB_SEARCH_HOME);
    expect(candidateProductDestination("teams", "/candidate/employee?view=schedule")).toBe("/candidate/employee?view=schedule");
    expect(candidateProductDestination("teams", "/employer/payroll")).toBe(TEAMS_MY_WORK_HOME);
    expect(TEAMS_LOCKED_HREF).toBe("/candidate/dashboard?teams=locked");
  });

  it("parses public CTA product intent", () => {
    expect(parseProductIntent("hiring")).toBe("hiring");
    expect(parseProductIntent("teams")).toBe("teams");
    expect(parseProductIntent("both")).toBe("both");
    expect(parseProductIntent("payroll")).toBeNull();
  });
});
