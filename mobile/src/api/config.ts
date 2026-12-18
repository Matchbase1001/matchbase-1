import Constants from "expo-constants";
import { Platform } from "react-native";

const DEV_PORT = 3000;

/**
 * Where the Matchbase web app (which also serves /api/v1) is running.
 * EXPO_PUBLIC_API_URL wins. Otherwise, in development, assume the Next.js server runs
 * on port 3000 of the same machine as the Expo dev server, which also works from a
 * physical iPhone on the same Wi-Fi when Next.js listens on 0.0.0.0.
 */
function resolveBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (Platform.OS === "web" && typeof window !== "undefined") return `${window.location.protocol}//${window.location.hostname}:${DEV_PORT}`;
  const host = Constants.expoConfig?.hostUri?.split(":")[0];
  return `http://${host || "localhost"}:${DEV_PORT}`;
}

export const API_BASE_URL = resolveBaseUrl();
export const API_URL_IS_CONFIGURED = Boolean(process.env.EXPO_PUBLIC_API_URL?.trim());
