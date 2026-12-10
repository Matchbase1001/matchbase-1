import { redirect } from "next/navigation";
import { isBetaMode } from "@/server/beta/mode";

/** Private beta keeps Matchbase Premium visible and unavailable. */
export default async function PremiumLayout({ children }: LayoutProps<"/candidate/premium">) {
  if (await isBetaMode()) redirect("/candidate/profile");
  return children;
}
