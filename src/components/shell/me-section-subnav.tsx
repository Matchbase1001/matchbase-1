import { cookies } from "next/headers";
import { ME_VIEWS, SectionSubnav, TEAMS_ME_VIEWS } from "@/components/shell/section-subnav";
import { PRODUCT_PREF_KEY } from "@/lib/products/types";
import { isBetaMode } from "@/server/beta/mode";

/** Me tabs. Hiring and Teams keep separate items; Settings and Privacy stay on both. */
export async function MeSectionSubnav({ className }: { className?: string }) {
  const beta = await isBetaMode();
  const product = (await cookies()).get(PRODUCT_PREF_KEY)?.value;
  const teams = product === "teams";
  return (
    <SectionSubnav
      label="Me"
      items={teams ? TEAMS_ME_VIEWS : ME_VIEWS}
      className={className}
      disabledHrefs={!teams && beta ? ["/candidate/verify", "/candidate/preferences"] : []}
    />
  );
}
