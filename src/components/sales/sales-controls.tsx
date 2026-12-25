"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form-controls";
import { disconnectSales, saveSalesSettings, staffingFromSales, syncSalesNow, loadSampleSales } from "@/server/actions/sales";

export function SyncButton() {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        variant="secondary"
        size="sm"
        disabled={busy}
        onClick={() =>
          start(async () => {
            const r = await syncSalesNow();
            setMsg(r.ok ? `Updated: ${r.data?.payments ?? 0} payments read.` : r.error);
            router.refresh();
          })
        }
      >
        {busy ? "Reading sales…" : "Sync now"}
      </Button>
      {msg ? <span className="text-[13px] text-muted-foreground">{msg}</span> : null}
    </span>
  );
}

export function SampleButton() {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <Button
      variant="secondary"
      disabled={busy}
      onClick={() =>
        start(async () => {
          await loadSampleSales();
          router.replace("/employer/sales");
          router.refresh();
        })
      }
    >
      {busy ? "Adding…" : "Try with sample sales (demo)"}
    </Button>
  );
}

export function DisconnectButton() {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={busy}
      onClick={() => {
        if (!confirm("Disconnect Square? Matchbase stops reading sales and deletes the sales it stored. Your Square account isn't changed.")) return;
        start(async () => {
          await disconnectSales();
          router.replace("/employer/sales");
          router.refresh();
        });
      }}
    >
      Disconnect Square
    </Button>
  );
}

export function SalesSettingsForm(props: {
  locations: { id: string; name: string; address?: string; active: boolean; workplaceId: string | null }[];
  workplaces: { id: string; label: string }[];
  target: { salesPerStaffHourCents: number; minStaff: number; maxStaff?: number };
}) {
  const router = useRouter();
  const [map, setMap] = useState<Record<string, string | null>>(Object.fromEntries(props.locations.map((l) => [l.id, l.workplaceId])));
  const [perHour, setPerHour] = useState(String(Math.round(props.target.salesPerStaffHourCents / 100)));
  const [min, setMin] = useState(String(props.target.minStaff));
  const [max, setMax] = useState(String(props.target.maxStaff ?? 12));
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveSalesSettings({ locationMap: map, target: { salesPerStaffHourCents: Math.round(Number(perHour) * 100), minStaff: Number(min), maxStaff: Number(max) } });
          setMsg(r.ok ? "Saved." : r.error);
          router.refresh();
        });
      }}
    >
      <div className="space-y-2">
        <p className="text-sm font-medium">Which Square location is which workspace</p>
        {props.locations.map((l) => (
          <div key={l.id} className="flex flex-wrap items-center gap-3">
            <span className="min-w-48 text-sm">
              {l.name}
              {l.address ? <span className="text-muted-foreground"> · {l.address}</span> : null}
              {!l.active ? <span className="text-muted-foreground"> (inactive)</span> : null}
            </span>
            <Select aria-label={`Workspace for ${l.name}`} value={map[l.id] ?? ""} onChange={(e) => setMap({ ...map, [l.id]: e.target.value || null })} wrapperClassName="w-64">
              <option value="">Don&apos;t use</option>
              {props.workplaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label}
                </option>
              ))}
            </Select>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <label className="text-sm">
          <span className="mb-1 block font-medium">Sales one person handles in an hour ($)</span>
          <Input type="number" min={10} step={10} value={perHour} onChange={(e) => setPerHour(e.target.value)} className="w-40" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">Fewest people while open</span>
          <Input type="number" min={0} max={20} value={min} onChange={(e) => setMin(e.target.value)} className="w-28" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">Most people at once</span>
          <Input type="number" min={1} max={100} value={max} onChange={(e) => setMax(e.target.value)} className="w-28" />
        </label>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
        {msg ? <span className="text-[13px] text-muted-foreground">{msg}</span> : null}
      </div>
    </form>
  );
}

export function UseForRosterButton({ workplaceId, label }: { workplaceId: string; label: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        disabled={busy}
        onClick={() => {
          if (!confirm(`Replace the staff needed for ${label} with these suggestions? Opening hours and shift rules stay. You can still change any hour on the roster.`)) return;
          start(async () => {
            const r = await staffingFromSales({ workplaceId });
            setMsg(r.ok ? `Done. The auto-roster now uses ${r.data?.blocks ?? 0} time blocks from ${r.data?.weeksUsed ?? 0} weeks of sales.` : r.error);
            router.refresh();
          });
        }}
      >
        {busy ? "Saving…" : "Use as staff needed on the roster"}
      </Button>
      {msg ? <span className="text-[13px] text-muted-foreground">{msg}</span> : null}
    </span>
  );
}
