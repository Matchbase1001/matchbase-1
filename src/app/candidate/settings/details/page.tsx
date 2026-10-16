import { redirect } from "next/navigation";

/** My Details now lives on My Dashboard. */
export default function MyDetailsRedirect() {
  redirect("/candidate/dashboard");
}
