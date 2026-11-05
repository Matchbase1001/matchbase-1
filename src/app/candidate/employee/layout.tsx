import { redirectUnlessActiveTeam } from "@/server/auth/candidate-teams";
import { getSessionUser } from "@/server/auth/session";
import { redirect } from "next/navigation";

export default async function CandidateEmployeeLayout({ children }: { children: React.ReactNode }) {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  await redirectUnlessActiveTeam(session.user);
  return children;
}
