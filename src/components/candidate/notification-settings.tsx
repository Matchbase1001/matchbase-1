"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Save } from "lucide-react";
import type { NotificationPreferences } from "@/lib/domain/types";
import { updateNotificationPrefs } from "@/server/actions/candidate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { Switch } from "@/components/ui/primitives";

const ROWS: { key: keyof Omit<NotificationPreferences, "maxClarificationsPerWeek">; title: string; description: string }[] = [
  { key: "inApp", title: "In-app notifications", description: "Shown in the bell menu." },
  { key: "email", title: "Email notifications", description: "Email delivery isn't configured in this environment, so nothing is sent yet." },
  { key: "clarificationRequests", title: "Follow-up questions", description: "Let employers ask short questions about your applications." },
  { key: "invitations", title: "Invitations to apply", description: "From employers who find your marketplace preview." },
  { key: "jobRecommendations", title: "Job recommendations", description: "Suggested jobs at the top of the Jobs tab." },
];

export function NotificationSettings({ initial }: { initial: NotificationPreferences }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-5">
      {ROWS.map((r) => (
        <label key={r.key} className="flex items-start justify-between gap-4">
          <span>
            <span className="block text-sm font-medium">{r.title}</span>
            <span className="block text-[13px] text-muted-foreground">{r.description}</span>
          </span>
          <Switch checked={v[r.key]} onCheckedChange={(c) => setV({ ...v, [r.key]: c })} aria-label={r.title} />
        </label>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label htmlFor="max-q" className="text-sm">
          <span className="block font-medium">Maximum follow-up questions per week</span>
          <span className="block text-[13px] text-muted-foreground">Across all employers. Set to 0 to pause them.</span>
        </label>
        <Input
          id="max-q"
          type="number"
          min={0}
          max={10}
          className="w-20"
          value={v.maxClarificationsPerWeek}
          onChange={(e) => setV({ ...v, maxClarificationsPerWeek: Math.max(0, Math.min(10, Number(e.target.value) || 0)) })}
        />
      </div>
      <Button
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await updateNotificationPrefs(v);
            if (!res.ok) toast.error(res.error);
            else {
              toast.success("Settings saved");
              router.refresh();
            }
          })
        }
      >
        <Save /> {pending ? "Saving…" : "Save settings"}
      </Button>
    </div>
  );
}
