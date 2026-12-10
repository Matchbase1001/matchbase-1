import { redirect } from "next/navigation";
import { isBetaMode } from "@/server/beta/mode";

/** Beta mode keeps applications with Find work, closed until beta is turned off. */
export default async function ApplicationsLayout({ children }: { children: React.ReactNode }) {
  if (await isBetaMode()) redirect("/candidate/dashboard");
  return children;
}
