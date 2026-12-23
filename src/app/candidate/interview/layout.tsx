import { redirect } from "next/navigation";
import { isBetaMode } from "@/server/beta/mode";

/** Interview practice stays in the product. Private beta keeps it closed until Premium returns. */
export default async function InterviewLayout({ children }: { children: React.ReactNode }) {
  if (await isBetaMode()) redirect("/candidate/dashboard");
  return children;
}
