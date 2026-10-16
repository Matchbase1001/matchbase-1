import { describe, expect, it } from "vitest";
import { localityLabel, locationHasPostcode, localitiesForPostcode, searchLocalities } from "@/lib/geo/au-localities";
import { jobDetailsSchema } from "@/lib/jobs/schema";
import { emptyJobDetails } from "@/lib/jobs/details";

describe("AU localities", () => {
  it("lists suburbs for a postcode", () => {
    const hits = localitiesForPostcode("2010");
    expect(hits.map((h) => h.suburb)).toContain("Surry Hills");
  });

  it("searches by suburb name and postcode", () => {
    expect(searchLocalities("surry")[0]?.suburb).toBe("Surry Hills");
    expect(searchLocalities("2010").some((h) => h.suburb === "Surry Hills")).toBe(true);
  });

  it("builds a searchable suburb + postcode label", () => {
    expect(localityLabel({ suburb: "Surry Hills", postcode: "2010" })).toBe("Surry Hills 2010");
    expect(locationHasPostcode("Surry Hills 2010")).toBe(true);
    expect(locationHasPostcode("Sydney, NSW")).toBe(false);
  });
});

describe("job location validation", () => {
  it("requires a suburb or postcode before publishing", () => {
    const bare = emptyJobDetails();
    expect(jobDetailsSchema.safeParse(bare).success).toBe(false);

    const withLocality = { ...bare, locationLabel: "Surry Hills 2010", title: "Barista", description: "Make coffee for weekend market customers every Saturday." };
    expect(jobDetailsSchema.safeParse(withLocality).success).toBe(true);
  });
});
