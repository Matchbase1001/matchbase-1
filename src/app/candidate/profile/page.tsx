import { redirect } from "next/navigation";

/** The My Details editor now lives under Settings. */
export default function ProfilePage() {
  redirect("/candidate/settings/details");
}
