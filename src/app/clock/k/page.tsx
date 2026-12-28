import type { Metadata } from "next";
import { QrCode, Smartphone } from "lucide-react";

export const metadata: Metadata = { title: "Clock in with the Matchbase app", robots: { index: false } };

/** Where a phone's own camera lands after scanning the tablet code. */
export default function ClockScanLanding() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 px-6 text-center">
      <span className="flex size-16 items-center justify-center rounded-3xl bg-primary/10 text-primary">
        <Smartphone className="size-8" aria-hidden />
      </span>
      <h1 className="text-2xl font-bold tracking-tight text-navy">Clock in with the Matchbase app</h1>
      <p className="text-[15px] text-muted-foreground">
        Your phone&apos;s camera can&apos;t clock you in. Open the <strong className="text-foreground">Matchbase</strong> app, tap{" "}
        <strong className="inline-flex items-center gap-1 text-foreground">
          <QrCode className="size-4" aria-hidden /> Scan QR code
        </strong>
        , and scan the code on the tablet again.
      </p>
    </main>
  );
}
