import { describe, expect, it } from "vitest";
import { bestGeofenceMatch, distanceMetres, evaluateGeofence, fencesForEmployee, isValidCoordinate, outsideMessage } from "@/lib/workforce/geofence";

// Royal Exhibition Building, Carlton VIC (approx. centre of the building).
const REB = { workplaceId: "wp_reb", label: "Royal Exhibition Building", latitude: -37.8047, longitude: 144.9717, radiusM: 500 };
// Flinders Street Station: about 2.2 km south.
const FLINDERS = { latitude: -37.8183, longitude: 144.9671 };
// A point roughly 300 m north of the REB centre.
const NORTH_300 = { latitude: -37.8020, longitude: 144.9717 };
// A point roughly 560 m north.
const NORTH_560 = { latitude: -37.79966, longitude: 144.9717 };

describe("distanceMetres", () => {
  it("is zero for the same point and symmetric", () => {
    expect(distanceMetres(REB, REB)).toBe(0);
    expect(Math.round(distanceMetres(REB, FLINDERS))).toBe(Math.round(distanceMetres(FLINDERS, REB)));
  });
  it("matches known distances to within a few metres", () => {
    expect(distanceMetres(REB, NORTH_300)).toBeGreaterThan(295);
    expect(distanceMetres(REB, NORTH_300)).toBeLessThan(305);
    expect(distanceMetres(REB, FLINDERS)).toBeGreaterThan(1500);
    expect(distanceMetres(REB, FLINDERS)).toBeLessThan(1600);
  });
});

describe("evaluateGeofence", () => {
  it("accepts a good fix inside the radius", () => {
    expect(evaluateGeofence(REB, { ...NORTH_300, accuracyM: 15 }).status).toBe("inside");
  });
  it("refuses a fix whose whole accuracy circle is outside", () => {
    const r = evaluateGeofence(REB, { ...FLINDERS, accuracyM: 30 });
    expect(r.status).toBe("outside");
    expect(outsideMessage(r)).toContain("km from Royal Exhibition Building");
  });
  it("refuses just outside the radius with a sharp fix", () => {
    expect(evaluateGeofence(REB, { ...NORTH_560, accuracyM: 10 }).status).toBe("outside");
  });
  it("does not refuse when a vague fix overlaps the circle", () => {
    expect(evaluateGeofence(REB, { ...NORTH_560, accuracyM: 200 }).status).toBe("uncertain");
  });
  it("never trusts a very vague fix as inside, even at the centre", () => {
    expect(evaluateGeofence(REB, { latitude: REB.latitude, longitude: REB.longitude, accuracyM: 800 }).status).toBe("uncertain");
  });
  it("trusts a moderately vague fix whose centre is inside", () => {
    expect(evaluateGeofence(REB, { ...NORTH_300, accuracyM: 120 }).status).toBe("inside");
  });
});

describe("bestGeofenceMatch", () => {
  const second = { workplaceId: "wp_cbd", label: "CBD store", latitude: -37.8136, longitude: 144.9631, radiusM: 200 };
  it("picks the workplace the person is actually at", () => {
    const r = bestGeofenceMatch([second, REB], { ...NORTH_300, accuracyM: 10 });
    expect(r?.workplaceId).toBe("wp_reb");
    expect(r?.status).toBe("inside");
  });
  it("returns null with no fences", () => {
    expect(bestGeofenceMatch([], { ...NORTH_300, accuracyM: 10 })).toBeNull();
  });
});

describe("fencesForEmployee", () => {
  const workplaces = [
    { id: "wp_reb", label: "REB", latitude: -37.8047, longitude: 144.9717, geofenceRadiusM: 500 },
    { id: "wp_office", label: "Office", latitude: null, longitude: null, geofenceRadiusM: null },
  ];
  it("uses the employee's assigned fenced workplaces", () => {
    expect(fencesForEmployee(workplaces, ["wp_reb"]).map((f) => f.workplaceId)).toEqual(["wp_reb"]);
  });
  it("applies no check when the assigned workplace has no location", () => {
    expect(fencesForEmployee(workplaces, ["wp_office"])).toEqual([]);
  });
  it("lets unassigned staff clock at any fenced workplace", () => {
    expect(fencesForEmployee(workplaces, []).map((f) => f.workplaceId)).toEqual(["wp_reb"]);
  });
});

describe("isValidCoordinate", () => {
  it("rejects null island and out-of-range values", () => {
    expect(isValidCoordinate({ latitude: 0, longitude: 0 })).toBe(false);
    expect(isValidCoordinate({ latitude: 91, longitude: 10 })).toBe(false);
    expect(isValidCoordinate({ latitude: -37.8, longitude: 144.9 })).toBe(true);
  });
});
