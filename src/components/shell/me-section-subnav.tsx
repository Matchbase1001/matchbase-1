import { ME_VIEWS, SectionSubnav } from "@/components/shell/section-subnav";
import { isBetaMode } from "@/server/beta/mode";

/** Me tabs. Verify stays visible during private beta, but it cannot be opened. */
export async function MeSectionSubnav({ className }: { className?: string }) {
  const beta = await isBetaMode();
  return <SectionSubnav label="Me" items={ME_VIEWS} className={className} disabledHrefs={beta ? ["/candidate/verify", "/candidate/preferences"] : []} />;
}
