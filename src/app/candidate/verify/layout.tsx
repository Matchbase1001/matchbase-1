import { redirect } from "next/navigation";
import { isBetaMode } from "@/server/beta/mode";

/** Private beta closes identity and employment verification, including direct links. */
export default async function VerifyLayout({ children }: LayoutProps<"/candidate/verify">) {
  if (await isBetaMode()) redirect("/candidate/profile");
  return children;
}
