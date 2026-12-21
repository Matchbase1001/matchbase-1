/**
 * Ask the browser for the phone's position for a clock punch.
 * Never throws: on failure it says why, so the server can explain what to fix.
 */
export type DeviceLocationResult = {
  location?: { latitude: number; longitude: number; accuracyM: number };
  locationError?: "permission_denied" | "unavailable" | "timeout" | "unsupported";
};

export function getDevicePosition(timeoutMs = 12_000): Promise<DeviceLocationResult> {
  if (typeof navigator === "undefined" || !("geolocation" in navigator)) return Promise.resolve({ locationError: "unsupported" });
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve({
          location: { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracyM: Math.max(0, p.coords.accuracy || 0) },
        }),
      (err) =>
        resolve({
          locationError: err.code === err.PERMISSION_DENIED ? "permission_denied" : err.code === err.TIMEOUT ? "timeout" : "unavailable",
        }),
      // A fresh, precise fix: a cached position could be from before the person left home.
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 15_000 },
    );
  });
}
