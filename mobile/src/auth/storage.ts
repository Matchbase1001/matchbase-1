import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/**
 * The access token, refresh token and session details are stored as separate
 * items to stay within SecureStore's per-item size limit.
 *
 * The session token lives in the iOS Keychain via SecureStore (device-only, never synced
 * to iCloud). SecureStore has no web implementation, so the web preview used for local
 * smoke testing falls back to sessionStorage, which is cleared when the tab closes.
 */
const options: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export async function getItem(key: string): Promise<string | null> {
  if (Platform.OS === "web") return globalThis.sessionStorage?.getItem(key) ?? null;
  return SecureStore.getItemAsync(key, options);
}

export async function setItem(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") return globalThis.sessionStorage?.setItem(key, value);
  await SecureStore.setItemAsync(key, value, options);
}

export async function removeItem(key: string): Promise<void> {
  if (Platform.OS === "web") return globalThis.sessionStorage?.removeItem(key);
  await SecureStore.deleteItemAsync(key, options);
}

export const KEYS = { token: "matchbase.session", refresh: "matchbase.refresh", meta: "matchbase.session-meta", mode: "matchbase.mode" } as const;
