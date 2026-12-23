import { redirect } from "next/navigation";
import { isBetaMode } from "@/server/beta/mode";

/** Premium stays in the product. Private beta keeps the pages closed until pricing is ready. */
export default async function PremiumLayout({ children }: LayoutProps<"/candidate/premium">) {
  if (await isBetaMode()) redirect("/candidate/dashboard");
  return children;
}
