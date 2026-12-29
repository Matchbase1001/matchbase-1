import { Alert, Linking, Platform, Share } from "react-native";
import { api, errorMessage } from "@/api/client";
import { t } from "@/lib/i18n";

/**
 * Subscribe the phone's calendar to your shifts. iPhone opens Calendar's "Subscribe"
 * sheet (webcal://); Android opens Google Calendar's add-by-link page. The feed updates
 * by itself when shifts are added, moved or cancelled.
 */
export async function addShiftsToCalendar(onError: (msg: string) => void) {
  let link: { https: string; webcal: string };
  try {
    link = await api.get<{ https: string; webcal: string }>("/employee/calendar-link");
  } catch (err) {
    onError(errorMessage(err));
    return;
  }
  const open = async () => {
    const url = Platform.OS === "ios" ? link.webcal : `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(link.webcal)}`;
    try {
      await Linking.openURL(url);
    } catch {
      await Share.share({ message: link.https }).catch(() => undefined);
    }
  };
  Alert.alert(
    t("Add shifts to your calendar"),
    t("Your shifts appear in your phone's calendar and update by themselves when your roster changes. The link is private to you, so don't share it."),
    [
      { text: t("Not now"), style: "cancel" },
      { text: t("Share link"), onPress: () => void Share.share({ message: link.https }).catch(() => undefined) },
      { text: Platform.OS === "ios" ? t("Add to Calendar") : t("Add to Google Calendar"), onPress: () => void open() },
    ],
  );
}
