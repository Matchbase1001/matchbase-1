import { redirect } from "next/navigation";
import { isBetaMode } from "@/server/beta/mode";

/** Private beta keeps Matchbase Premium visible and unavailable. */
export default function PremiumLayout({ children }: LayoutProps<"/candidate/premium">) {
  if (isBetaMode()) redirect("/candidate/profile");
  return children;
}
