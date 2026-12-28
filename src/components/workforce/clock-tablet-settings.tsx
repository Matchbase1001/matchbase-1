"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { Copy, MapPin, MonitorSmartphone, Plus, Tablet, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form-controls";
import type { ClockMethod } from "@/lib/domain/types";
import { CLOCK_METHOD_LABEL } from "@/lib/workforce/clock-method";
import { createClockTablet, removeClockTablet, saveClockMethod, pairThisDeviceAsClockTablet } from "@/server/actions/clock-kiosk";

type Device = { id: string; label: string; paired: boolean; lastSeenAt?: string; pairExpiresAt?: string };
type Place = { id: string; label: string; method: ClockMethod; radiusM?: number; devices: Device[] };

const METHOD_HELP: Record<ClockMethod, string> = {
  location: "Staff clock in from their phone when its GPS says they're at the venue.",
  scan_or_location: "Staff scan the QR code on the tablet, or use GPS if they can't. Scans are the stronger proof.",
  scan: "Staff must scan the QR code on the tablet. GPS is still recorded and flagged on the timesheet if it disagrees.",
};

/** The three options side by side, for the "?" help. */
const METHOD_DETAIL: Record<ClockMethod, { how: string; needs: string; best: string }> = {
  location: {
    how: "Staff hold the clock-in ring in the app. It works when their phone's GPS is inside the area you set around the shop.",
    needs: "A GPS area for the shop. No tablet.",
    best: "Small teams you trust, or places with no tablet.",
  },
  scan_or_location: {
    how: "Staff scan the QR code on the tablet, or use GPS if the tablet is off or they can't scan.",
    needs: "A tablet and a GPS area.",
    best: "Moving to QR codes, while keeping a backup.",
  },
  scan: {
    how: "Staff can only clock in and out by scanning the tablet's QR code. GPS is still saved, and a mismatch is flagged on the timesheet.",
    needs: "A tablet that's on whenever people start or finish, and everyone on the latest app.",
    best: "The strongest proof someone is really at work, such as big events.",
  },
};

function MethodHelp({ current }: { current: ClockMethod }) {
  return (
    <div className="mt-3 grid gap-2 sm:grid-cols-3" role="region" aria-label="The clock-in options compared">
      {(Object.keys(METHOD_DETAIL) as ClockMethod[]).map((m) => (
        <div key={m} className={`rounded-xl border p-3 text-[13px] ${m === current ? "border-primary bg-primary/5" : "border-border"}`}>
          <p className="flex items-center gap-1.5 font-semibold text-foreground">
            {CLOCK_METHOD_LABEL[m]}
            {m === current ? <span className="rounded-full bg-primary px-1.5 py-px text-[11px] font-semibold text-primary-foreground">Chosen</span> : null}
          </p>
          <p className="mt-1.5 text-muted-foreground">{METHOD_DETAIL[m].how}</p>
          <p className="mt-1.5 text-muted-foreground">
            <span className="font-medium text-foreground">Needs: </span>
            {METHOD_DETAIL[m].needs}
          </p>
          <p className="mt-1 text-muted-foreground">
            <span className="font-medium text-foreground">Best for: </span>
            {METHOD_DETAIL[m].best}
          </p>
        </div>
      ))}
    </div>
  );
}

const ago = (iso?: string) => {
  if (!iso) return "never";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 15) return "just now";
  if (mins < 60 * 24) return `${Math.round(mins / 60) || 1}h ago`;
  return `${Math.round(mins / 1440)} days ago`;
};

/** Clock-in tablet: how staff prove they're at the venue. */
export function ClockTabletSettings({ places, siteUrl }: { places: Place[]; siteUrl: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [link, setLink] = useState<{ placeId: string; url: string; qr: string } | null>(null);
  const [helpFor, setHelpFor] = useState<string | null>(null);

  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, done?: string, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return void toast.error(res.error ?? "Something went wrong.");
      if (done) toast.success(done);
      after?.();
      router.refresh();
    });

  return (
    <section id="clock-tablet" className="scroll-mt-24 rounded-3xl border border-card-border bg-surface p-5 shadow-card">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Tablet className="size-5" aria-hidden />
        </span>
        <div>
          <h2 className="text-[17px] font-semibold">Clock-in tablet</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Put a tablet at the counter. It shows a code that changes every 30 seconds, and staff scan it with the Matchbase app on their own phone. That proves they&apos;re really there, and their
            own sign-in proves who they are.
          </p>
        </div>
      </div>

      <div className="mt-5 space-y-4">
        {places.map((p) => (
          <div key={p.id} className="rounded-2xl border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-semibold">{p.label}</h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHelpFor(helpFor === p.id ? null : p.id)}
                  aria-expanded={helpFor === p.id}
                  aria-label="What's the difference between the clock-in options?"
                  title="What's the difference?"
                  className="inline-flex size-6 items-center justify-center rounded-full border border-border text-xs font-bold text-muted-foreground hover:border-primary hover:text-primary"
                >
                  ?
                </button>
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  How staff clock in
                  <Select value={p.method} disabled={pending} onChange={(e) => act(() => saveClockMethod({ workplaceId: p.id, method: e.target.value }), "Saved")} className="h-9 min-w-[16rem]">
                    {(Object.keys(CLOCK_METHOD_LABEL) as ClockMethod[]).map((m) => (
                      <option key={m} value={m}>
                        {CLOCK_METHOD_LABEL[m]}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">{METHOD_HELP[p.method]}</p>
            {helpFor === p.id ? <MethodHelp current={p.method} /> : null}
            <p className="mt-1 flex items-center gap-1.5 text-[13px] text-muted-foreground">
              <MapPin className="size-3.5" aria-hidden />
              {p.radiusM ? `GPS area: ${p.radiusM} m around the venue. ` : "No GPS area set yet. "}
              <Link href="/employer/details#locations" className="font-medium text-primary hover:underline">
                {p.radiusM ? "Change" : "Set it"}
              </Link>
              {p.radiusM && p.radiusM > 200 ? <span className="text-warning-fg"> · For a city shop, 100–150 m is tighter.</span> : null}
            </p>
            {p.method !== "location" && !p.devices.some((d) => d.paired) ? (
              <p className="mt-2 rounded-xl bg-warning-bg px-3 py-2 text-sm text-warning-fg">No tablet is set up here yet, so nobody can scan. Set one up below.</p>
            ) : null}

            {p.devices.length ? (
              <ul className="mt-3 divide-y divide-border rounded-xl border border-border">
                {p.devices.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                    <MonitorSmartphone className="size-4 text-muted-foreground" aria-hidden />
                    <span className="font-medium">{d.label}</span>
                    <span className="text-muted-foreground">{d.paired ? `On ${ago(d.lastSeenAt)}` : "Waiting for set-up link"}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="ml-auto text-danger-fg"
                      disabled={pending}
                      onClick={() => {
                        if (window.confirm(`Remove ${d.label}? It stops showing codes straight away.`)) act(() => removeClockTablet({ deviceId: d.id }), "Tablet removed");
                      }}
                    >
                      <Trash2 className="size-4" aria-hidden /> Remove
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                disabled={pending}
                onClick={() =>
                  act(
                    () => pairThisDeviceAsClockTablet({ workplaceId: p.id }),
                    undefined,
                    () => router.push("/kiosk"),
                  )
                }
              >
                <Tablet className="size-4" aria-hidden /> Use this tablet for clock-in
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const res = await createClockTablet({ workplaceId: p.id });
                    if (!res.ok) return void toast.error(res.error);
                    const url = `${siteUrl.replace(/\/$/, "")}/kiosk?pair=${encodeURIComponent(res.data!.pairToken)}`;
                    setLink({ placeId: p.id, url, qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }) });
                    router.refresh();
                  })
                }
              >
                <Plus className="size-4" aria-hidden /> Set up another tablet
              </Button>
            </div>

            {link?.placeId === p.id ? (
              <div className="mt-3 flex flex-wrap items-center gap-4 rounded-xl bg-surface-subtle p-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- data URL made in the browser */}
                <img src={link.qr} alt="Set-up code for the tablet" className="size-36 rounded-lg bg-white p-1" />
                <div className="min-w-0 flex-1 space-y-2 text-sm">
                  <p className="font-medium">Scan this with the tablet&apos;s camera, or open the link on it.</p>
                  <p className="text-muted-foreground">Works once, for the next 30 minutes. Don&apos;t share it with staff.</p>
                  <Button type="button" size="sm" variant="secondary" onClick={() => void navigator.clipboard.writeText(link.url).then(() => toast.success("Link copied"))}>
                    <Copy className="size-4" aria-hidden /> Copy link
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}
