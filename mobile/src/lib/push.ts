/**
 * Phone push notifications: after sign-in the app asks permission once,
 * registers this phone's Expo push token with Matchbase, and opens the right
 * screen when a notification is tapped.
 */
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";
import { api } from "@/api/client";
import { openWeb } from "@/lib/web";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/** Website link in a notification → the app screen for it. */
export function appPathFor(href: string | undefined, mode: "candidate" | "employer"): string {
  const h = href ?? "";
  if (/messages|conversationId|chat/.test(h)) return "/chat";
  if (mode === "employer") {
    if (/timesheet|approv|leave|swap/.test(h)) return "/teams/approvals";
    if (/roster|schedule|shift/.test(h)) return "/teams/schedule";
    if (/team|people/.test(h)) return "/teams/people";
    if (/applic|candidate|hiring|jobs/.test(h)) return "/employer/dashboard";
    return "/teams/home";
  }
  if (h.startsWith("/work/")) return h;
  if (h === "/clock") return "/work/today";
  if (/pickup/.test(h)) return "/work/schedule";
  if (/leave|request/.test(h)) return "/work/requests";
  if (/timesheet|hours/.test(h)) return "/work/hours";
  if (/employee|shift|roster|swap/.test(h)) return "/work/schedule";
  if (/profile/.test(h)) return "/candidate/profile";
  return "/";
}

async function register(): Promise<void> {
  if (Platform.OS === "web") return;
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", { name: "Matchbase", importance: Notifications.AndroidImportance.HIGH });
  }
  const current = await Notifications.getPermissionsAsync();
  const granted = current.granted || (current.canAskAgain && (await Notifications.requestPermissionsAsync()).granted);
  if (!granted) return;
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? Constants.easConfig?.projectId;
  const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
  await api.post("/me/push-token", { token, platform: Platform.OS === "android" ? "android" : "ios" });
}

/** Register when signed in (real accounts only) and route notification taps. */
export function usePushNotifications(signedIn: boolean, mode: "candidate" | "employer" | undefined, isDemo: boolean) {
  useEffect(() => {
    if (!signedIn || isDemo) return;
    register().catch(() => undefined);
  }, [signedIn, isDemo]);
  useEffect(() => {
    if (!signedIn || !mode) return;
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      const href = (r.notification.request.content.data as { href?: string } | undefined)?.href;
      // Interview booking links open the booking page.
      if (href?.startsWith("/book/")) void openWeb(href);
      else router.push(appPathFor(href, mode) as never);
    });
    return () => sub.remove();
  }, [signedIn, mode]);
}
