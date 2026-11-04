import { redirect } from "next/navigation";

/** Teams → Time destination. Timesheet review stays the implementation route. */
export default function TeamsTimeAliasPage() {
  redirect("/employer/timesheets");
}
