import { redirect } from "next/navigation";

/** Hiring home is Today (`/employer/dashboard`); keep this path as a redirect for old links. */
export default function HiringOverviewRedirect() {
  redirect("/employer/dashboard");
}
