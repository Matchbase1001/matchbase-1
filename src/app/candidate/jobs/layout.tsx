import { redirect } from "next/navigation";
import { isBetaMode } from "@/server/beta/mode";

/** Beta mode keeps Find work in the product, but nobody can open it. */
export default async function JobsLayout({ children }: { children: React.ReactNode }) {
  if (await isBetaMode()) redirect("/candidate/dashboard");
  return children;
}
