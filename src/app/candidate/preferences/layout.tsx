import { redirect } from "next/navigation";
import { isBetaMode } from "@/server/beta/mode";

/** Private beta keeps Preferences visible and unavailable, including direct links. */
export default async function PreferencesLayout({ children }: LayoutProps<"/candidate/preferences">) {
  if (await isBetaMode()) redirect("/candidate/profile");
  return children;
}
