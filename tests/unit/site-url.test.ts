import { describe, expect, it } from "vitest";
import { LIVE_SITE_URL, resolveSiteUrl } from "@/config/brand";
import { publicApplicationUrl } from "@/lib/jobs/public-link";

describe("resolveSiteUrl", () => {
  it("keeps local development on localhost", () => {
    expect(resolveSiteUrl("http://localhost:3000")).toBe("http://localhost:3000");
    expect(resolveSiteUrl(undefined)).toBe("http://localhost:3000");
  });

  it("uses the live Matchbase domain for production hosts", () => {
    expect(resolveSiteUrl("https://www.matchbase.com.au")).toBe(LIVE_SITE_URL);
    expect(resolveSiteUrl("https://matchbase.com.au/")).toBe(LIVE_SITE_URL);
    expect(resolveSiteUrl("https://matchbase1001-matchbase2.vercel.app")).toBe(LIVE_SITE_URL);
    expect(resolveSiteUrl("https://matchbase1001.vercel.app")).toBe(LIVE_SITE_URL);
  });

  it("leaves preview deployments on their own host", () => {
    expect(resolveSiteUrl("https://matchbase1001-git-development-matchbase2.vercel.app")).toBe(
      "https://matchbase1001-git-development-matchbase2.vercel.app",
    );
  });
});

describe("publicApplicationUrl", () => {
  it("builds a copyable apply link from the resolved site address", () => {
    expect(publicApplicationUrl("bts-pop-up-draft-9b4ad9")).toBe(`${resolveSiteUrl()}/apply/bts-pop-up-draft-9b4ad9`);
  });
});
