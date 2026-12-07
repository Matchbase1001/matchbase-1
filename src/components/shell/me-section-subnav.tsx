import { ME_VIEWS, SectionSubnav } from "@/components/shell/section-subnav";
import { isBetaMode } from "@/server/beta/mode";

/** Me tabs. Verify stays visible during private beta, but it cannot be opened. */
export function MeSectionSubnav({ className }: { className?: string }) {
  const beta = isBetaMode();
  return <SectionSubnav label="Me" items={ME_VIEWS} className={className} disabledHrefs={beta ? ["/candidate/verify"] : []} />;
}
