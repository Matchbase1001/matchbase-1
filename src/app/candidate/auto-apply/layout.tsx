import { redirect } from "next/navigation";
import { isBetaMode } from "@/server/beta/mode";

/** Beta mode keeps auto-apply with Find work, closed until beta is turned off. */
export default async function AutoApplyLayout({ children }: { children: React.ReactNode }) {
  if (await isBetaMode()) redirect("/candidate/dashboard");
  return children;
}
