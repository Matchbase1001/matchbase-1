import { redirect } from "next/navigation";

/** Availability editing now lives on My Dashboard. */
export default function AvailabilityRedirect() {
  redirect("/candidate/dashboard#availability");
}
