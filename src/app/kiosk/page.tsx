import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { KIOSK_COOKIE } from "@/lib/workforce/clock-kiosk";
import { kioskFromCookie } from "@/server/clock-kiosk";
import { KioskPair, KioskScreen } from "./kiosk-screen";

export const metadata: Metadata = { title: "Clock in · Matchbase", robots: { index: false } };
export const viewport: Viewport = { themeColor: "#0A6BF0" };
export const dynamic = "force-dynamic";

/** The clock-in tablet at the workplace. */
export default async function KioskPage({ searchParams }: { searchParams: Promise<{ pair?: string }> }) {
  const sp = await searchParams;
  if (sp.pair) return <KioskPair pairToken={sp.pair} />;
  const session = await kioskFromCookie((await cookies()).get(KIOSK_COOKIE)?.value);
  if (!session) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="text-3xl font-bold tracking-tight text-navy">This tablet isn&apos;t set up for clock-in</h1>
        <p className="text-[15px] text-muted-foreground">
          A manager signs in to Matchbase on this tablet, opens <strong className="text-foreground">Time &amp; attendance</strong>, and taps{" "}
          <strong className="text-foreground">Use this tablet for clock-in</strong>. Or open a set-up link made there.
        </p>
        <a href="/employers/login?next=/employer/time%23clock-tablet" className="mt-2 inline-flex h-11 items-center rounded-xl bg-primary px-5 font-semibold text-primary-foreground">
          Sign in as a manager
        </a>
      </main>
    );
  }
  return <KioskScreen orgName={session.orgName} workplace={session.workplace?.label ?? session.device.label} timeZone={session.workplace?.timezone ?? "Australia/Melbourne"} />;
}
