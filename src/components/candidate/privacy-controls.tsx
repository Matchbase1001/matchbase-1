"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { setConsent, setMarketplaceSettings } from "@/server/actions/candidate";
import { Switch } from "@/components/ui/primitives";

export function MarketplaceControls({ discoverable, paused }: { discoverable: boolean; paused: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const apply = (next: { discoverable: boolean; paused: boolean }, msg: string) =>
    start(async () => {
      const res = await setMarketplaceSettings(next);
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(msg);
        router.refresh();
      }
    });
  return (
    <div className="space-y-4">
      <Row
        title="Let employers find me"
        description="Employers on eligible plans can see a preview of your profile (no name or contact details) and invite you to apply. Applying to one employer never makes you searchable by others."
        checked={discoverable}
        disabled={pending}
        onChange={(v) => apply({ discoverable: v, paused: v ? paused : false }, v ? "You're now discoverable" : "You're no longer discoverable")}
      />
      <Row
        title="Pause for now"
        description="Temporarily hide your profile without losing your settings."
        checked={paused}
        disabled={pending || !discoverable}
        onChange={(v) => apply({ discoverable, paused: v }, v ? "Profile paused" : "Profile visible again")}
      />
    </div>
  );
}

export function ConsentSwitch({ type, granted, title, description }: { type: "marketing_email" | "clarification_messages"; granted: boolean; title: string; description: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Row
      title={title}
      description={description}
      checked={granted}
      disabled={pending}
      onChange={(v) =>
        start(async () => {
          const res = await setConsent(type, v);
          if (!res.ok) toast.error(res.error);
          else {
            toast.success("Preference saved");
            router.refresh();
          }
        })
      }
    />
  );
}

function Row({ title, description, checked, disabled, onChange }: { title: string; description: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start justify-between gap-4">
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-[13px] text-muted-foreground">{description}</span>
      </span>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} aria-label={title} />
    </label>
  );
}
