import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { Send } from "lucide-react-native";
import { useState } from "react";
import { api, errorMessage } from "@/api/client";
import { clock, dateLabel, hoursLabel } from "@/api/roster";
import { FIX_KEY } from "@/api/staff";
import { useMyWork } from "@/api/teams";
import { Button, Card, Chip, ChipBar, Screen, Section, Stepper, Text, TextField, useToast, VStack } from "@/components/ui";
import { t } from "@/lib/i18n";
import { space } from "@/theme";

/** Offset of a time zone from UTC at an instant, in ms. */
function offsetAt(ms: number, tz: string) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
  const g = (k: string) => Number(p.find((x) => x.type === k)?.value ?? 0);
  return Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - Math.floor(ms / 1000) * 1000;
}
/** A wall-clock time at the workplace as an ISO instant. Minutes may pass 1440 (after midnight). */
function zonedIso(date: string, mins: number, tz: string) {
  const [y, m, d] = date.split("-").map(Number);
  const guess = Date.UTC(y!, m! - 1, d!, 0, mins);
  let at = guess - offsetAt(guess, tz);
  const again = offsetAt(at, tz);
  if (guess - again !== at) at = guess - again;
  return new Date(at).toISOString();
}
function wall(iso: string, tz: string) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  const g = (k: string) => p.find((x) => x.type === k)?.value ?? "0";
  return { date: `${g("year")}-${g("month")}-${g("day")}`, mins: Number(g("hour")) * 60 + Number(g("minute")) };
}

const REASONS = ["Forgot to clock out", "Forgot to clock in", "Clocked in late by mistake", "Stayed back to finish", "Phone or app problem"];

/**
 * Ask your manager to fix your hours: forgot to clock out, missed a clock-in, or the times
 * are wrong. It goes to their Approvals in the app and on the website; your timesheet is
 * replaced only when they approve.
 */
export default function FixHours() {
  const p = useLocalSearchParams<{ timesheetId?: string; employmentId?: string; startsAt?: string; endsAt?: string; tz?: string }>();
  const toast = useToast();
  const qc = useQueryClient();
  const work = useMyWork();
  const jobs = work.data?.employments.filter((e) => e.status === "active") ?? [];
  const [jobId, setJobId] = useState(p.employmentId ?? "");
  const job = jobs.find((e) => e.employmentId === (jobId || jobs[0]?.employmentId));
  const tz = p.tz || job?.timeZone || "Australia/Melbourne";
  const from = p.startsAt ? wall(p.startsAt, tz) : null;
  const to = p.endsAt ? wall(p.endsAt, tz) : null;
  const [now] = useState(() => Date.now());
  const days = Array.from({ length: 14 }, (_, i) => new Date(now - i * 86_400_000).toLocaleDateString("en-CA", { timeZone: tz }));
  const [date, setDate] = useState(from?.date ?? days[0]!);
  const [start, setStart] = useState(from?.mins ?? 9 * 60);
  const [end, setEnd] = useState(() => (to && from ? (to.date === from.date ? to.mins : to.mins + 1440) : 17 * 60));
  const [reason, setReason] = useState("");
  const send = useMutation({
    mutationFn: () =>
      api.post("/employee/fix-requests", {
        employmentId: job?.employmentId,
        timesheetId: p.timesheetId || undefined,
        startsAt: zonedIso(date, start, tz),
        endsAt: zonedIso(date, end, tz),
        reason: reason.trim(),
      }),
    onSuccess: () => {
      toast.success(t("Sent to your manager. You'll see the answer in Time off."));
      void qc.invalidateQueries({ queryKey: FIX_KEY });
      void qc.invalidateQueries({ queryKey: ["employee", "work"] });
      router.back();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const valid = !!job && end > start && end - start <= 16 * 60 && reason.trim().length >= 3;
  return (
    <Screen>
      <VStack gap={space.lg}>
        <Text color="muted" variant="subhead" style={{ paddingHorizontal: space.xs }}>
          {p.timesheetId
            ? t("Put the times you actually worked. Your manager checks them, and your timesheet changes only when they approve.")
            : t("Missed clocking in or out completely? Add the shift here and your manager will check it.")}
        </Text>
        {jobs.length > 1 && !p.employmentId ? (
          <ChipBar>
            {jobs.map((e) => (
              <Chip key={e.employmentId} label={e.orgName} selected={job?.employmentId === e.employmentId} onPress={() => setJobId(e.employmentId)} />
            ))}
          </ChipBar>
        ) : null}
        {!p.timesheetId ? (
          <Section title={t("Which day")}>
            <ChipBar>
              {days.map((d) => (
                <Chip key={d} label={dateLabel(d)} selected={d === date} onPress={() => setDate(d)} />
              ))}
            </ChipBar>
          </Section>
        ) : null}
        <Card>
          {p.timesheetId && from && to ? (
            <Text variant="footnote" color="muted">
              {t("Recorded: {from} – {to}", { from: clock(from.mins), to: clock(to.mins) })}
            </Text>
          ) : null}
          <Stepper label={t("Started")} value={start} onChange={setStart} min={0} max={1425} step={15} format={clock} />
          <Stepper label={t("Finished")} value={end} onChange={setEnd} min={15} max={2865} step={15} format={(m) => `${clock(m % 1440)}${m >= 1440 ? ` ${t("(next day)")}` : ""}`} />
          <Text variant="footnote" color={end > start ? "muted" : "dangerFg"}>
            {end > start ? t("{h} including breaks", { h: hoursLabel(end - start) }) : t("Finish must be after start.")}
          </Text>
        </Card>
        <Section title={t("What happened?")}>
          <ChipBar>
            {REASONS.map((r) => (
              <Chip key={r} label={t(r)} selected={reason === t(r)} onPress={() => setReason(t(r))} />
            ))}
          </ChipBar>
        </Section>
        <TextField label={t("Note for your manager")} value={reason} onChangeText={setReason} multiline maxLength={500} placeholder={t("For example: I stayed until close to finish the stock count.")} />
        <Button label={t("Send to manager")} icon={Send} loading={send.isPending} disabled={!valid || send.isPending} onPress={() => send.mutate()} />
      </VStack>
    </Screen>
  );
}
