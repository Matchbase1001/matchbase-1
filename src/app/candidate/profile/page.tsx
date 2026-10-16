import { redirect } from "next/navigation";

/** Profile editing now lives on My Dashboard. */
export default function ProfileRedirect() {
  redirect("/candidate/dashboard");
}
