import { SectionSubnav } from "@/components/shell/section-subnav";
import { isBetaMode } from "@/server/beta/mode";

const FIND_WORK_VIEWS = [
  { href: "/candidate/jobs", label: "Jobs" },
  { href: "/candidate/applications", label: "Applications" },
  { href: "/candidate/invitations", label: "Invitations" },
  { href: "/candidate/auto-apply", label: "Application assistant" },
];

/** Find work tabs. Beta keeps the job list open and leaves the application assistant coming soon. */
export async function FindWorkSubnav() {
  const beta = await isBetaMode();
  return <SectionSubnav label="Find work" items={FIND_WORK_VIEWS} disabledHrefs={beta ? ["/candidate/auto-apply"] : []} />;
}
