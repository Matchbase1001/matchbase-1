import { redirect } from "next/navigation";
import { getSessionUser, homeForAsync } from "@/server/auth/session";

export default async function CandidateIndex() {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  redirect(await homeForAsync(session.user));
}
