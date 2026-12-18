import * as WebBrowser from "expo-web-browser";
import { API_BASE_URL } from "@/api/config";

/** Opens a page of the Matchbase web app. The web app uses its own sign-in (cookies), separate from the app's token. */
export function openWeb(path: string) {
  return WebBrowser.openBrowserAsync(`${API_BASE_URL}${path}`, { presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET });
}
