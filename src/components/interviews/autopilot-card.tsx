"use client";

import { useEffect, useState, useTransition } from "react";
import { Bot, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/form-controls";
import { fillMyRoster, getAutopilot, runAutopilot, setAutopilot } from "@/server/actions/autopilot";
import { inviteToBookInterview } from "@/server/actions/interview-booking";

/** Turn on Hiring Autopilot for this job, choose the score bar, and run it over existing applicants. */
export function AutopilotCard({ jobId, canManage }: { jobId: string; canManage: boolean }) {
  const [s, setS] = useState<{ enabled: boolean; minScore: number; askMissing: boolean; lastRunAt?: string; invitedCount: number } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [fill, setFill] = useState<{ picked: { id: string; name: string; score: number | null }[]; covered: number; of: number; uncovered: string[] } | null>(null);
  useEffect(() => {
    void getAutopilot(jobId).then((r) => r.ok && setS(r.data!));
  }, [jobId]);
  if (!s) return null;
  const save = (next: Partial<typeof s>) =>
    start(async () => {
      const merged = { ...s, ...next };
      setS(merged);
      const r = await setAutopilot({ jobId, enabled: merged.enabled, minScore: merged.minScore, askMissing: merged.askMissing });
      setMsg(r.ok ? null : r.error);
    });
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Bot className="size-5" aria-hidden /> Hiring Autopilot {s.enabled ? <span className="rounded bg-positive-bg px-2 py-0.5 text-xs text-positive-fg">On</span> : null}
          </CardTitle>
          <CardDescription>
            Applicants who meet every must-have and score at or above your bar are shortlisted the moment they apply and can book an interview straight away, while seats are free. Anyone with an
            unknown must-have is asked the missing questions. Nobody is rejected automatically; you make every hiring decision.
          </CardDescription>
        </div>
        {canManage ? (
          <Button type="button" variant={s.enabled ? "secondary" : "primary"} size="sm" disabled={pending} onClick={() => save({ enabled: !s.enabled })}>
            {s.enabled ? "Turn off" : "Turn on"}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-wrap items-end gap-4 text-sm">
        <label className="space-y-1">
          <span className="block font-medium">Shortlist at score</span>
          <Select value={String(s.minScore)} disabled={!canManage || pending} onChange={(e) => save({ minScore: Number(e.target.value) })} aria-label="Lowest score that gets an interview invitation">
            {[50, 60, 70, 80, 85, 90].map((v) => (
              <option key={v} value={v}>
                {v}+ out of 100
              </option>
            ))}
          </Select>
        </label>
        <label className="flex items-center gap-2 pb-2">
          <input type="checkbox" checked={s.askMissing} disabled={!canManage || pending} onChange={(e) => save({ askMissing: e.target.checked })} /> Ask applicants for missing must-have answers
        </label>
        {canManage && s.enabled ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await runAutopilot(jobId);
                setMsg(
                  r.ok
                    ? `Invited ${r.data!.invited} to book${r.data!.seatsLeft ? "" : " (no free interview seats: add an interview day below)"}, asked ${r.data!.asked} for missing answers.`
                    : r.error,
                );
                const g = await getAutopilot(jobId);
                if (g.ok) setS(g.data!);
              })
            }
          >
            <Play className="size-4" aria-hidden /> Run on current applicants
          </Button>
        ) : null}
        <p className="w-full text-[13px] text-muted-foreground">
          {s.invitedCount} invited so far{s.lastRunAt ? ` · last run ${new Date(s.lastRunAt).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" })}` : ""}
        </p>
        {canManage ? (
          <div className="w-full space-y-2 rounded-lg border border-border p-3">
            <p className="font-medium">Fill my roster</p>
            <p className="text-[13px] text-muted-foreground">
              The smallest group of applicants who meet every must-have and together cover your hardest-to-fill times (from the workplace&apos;s staff-needed plan).
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await fillMyRoster(jobId);
                  if (r.ok) setFill(r.data!);
                  else setMsg(r.error);
                })
              }
            >
              Find the group
            </Button>
            {fill ? (
              fill.of === 0 ? (
                <p className="text-[13px]">Your current team already covers the staffing plan. No extra people are needed.</p>
              ) : (
                <div className="space-y-2">
                  <p className="text-[13px]">
                    {fill.picked.length} {fill.picked.length === 1 ? "person covers" : "people cover"} {fill.covered} of {fill.of} hard-to-fill blocks
                    {fill.uncovered.length ? `. Still uncovered: ${fill.uncovered.slice(0, 4).join(", ")}${fill.uncovered.length > 4 ? "…" : ""}` : ""}.
                  </p>
                  <p className="text-[13px] text-muted-foreground">
                    {fill.picked
                      .slice(0, 12)
                      .map((p) => `${p.name}${p.score != null ? ` (${p.score})` : ""}`)
                      .join(", ")}
                    {fill.picked.length > 12 ? "…" : ""}
                  </p>
                  {fill.picked.length ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          const r = await inviteToBookInterview({ applicationIds: fill.picked.map((p) => p.id) });
                          setMsg(r.ok ? `Invited ${r.data!.invited} to book an interview.` : r.error);
                        })
                      }
                    >
                      Invite these {fill.picked.length} to book
                    </Button>
                  ) : null}
                </div>
              )
            ) : null}
          </div>
        ) : null}
        {msg ? <p className="w-full text-[13px]">{msg}</p> : null}
      </CardContent>
    </Card>
  );
}
