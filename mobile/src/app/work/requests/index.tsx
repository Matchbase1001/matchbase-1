import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { ClockAlert, Plane, Send, Undo2, Wrench } from "lucide-react-native";
import { useMemo, useState } from "react";
import { api, errorMessage } from "@/api/client";
import { dateLabel, localDate, useUnavailable } from "@/api/roster";
import { useMyWork, type MyWork } from "@/api/teams";
import { useFixRequests, type FixRequest } from "@/api/staff";
import { UnavailableList } from "@/components/work/shift-lists";
import { Badge, Banner, Button, Card, Chip, ChipBar, ErrorState, HStack, Screen, SegmentedControl, Section, SkeletonList, Stepper, Text, TextField, useToast, VStack } from "@/components/ui";
import { space } from "@/theme";
import { t } from "@/lib/i18n";

type Tab = "leave" | "unavailable" | "fix";
const KINDS = [
  { value: "annual", label: "Annual leave" },
  { value: "sick", label: "Sick" },
  { value: "carers", label: "Carer's" },
  { value: "unpaid", label: "Unpaid" },
  { value: "other", label: "Other" },
] as const;
const LEAVE_STATUS: Record<string, { label: string; tone: "warning" | "positive" | "danger" | "neutral" }> = {
  pending: { label: "Waiting", tone: "warning" },
  approved: { label: "Approved", tone: "positive" },
  declined: { label: "Declined", tone: "danger" },
};

export default function WorkRequests() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const asked: Tab | null = params.tab === "fix" || params.tab === "unavailable" || params.tab === "leave" ? params.tab : null;
  // A link (from Hours) picks the tab; tapping the control afterwards wins until the link changes.
  const [picked, setPicked] = useState<{ tab: Tab; forLink: string | null }>({ tab: "leave", forLink: null });
  const tab: Tab = asked && picked.forLink !== asked ? asked : picked.tab;
  const setTab = (next: Tab) => setPicked({ tab: next, forLink: asked });
  const work = useMyWork();
  const unavailable = useUnavailable();
  const fixes = useFixRequests();
  const waitingFixes = fixes.data?.requests.filter((r) => r.status === "pending").length ?? 0;
  return (
    <Screen onRefresh={() => Promise.all([work.refetch(), unavailable.refetch(), fixes.refetch()])}>
      <VStack gap={space.lg}>
        <SegmentedControl<Tab>
          accessibilityLabel="Time off or dates you can't work"
          value={tab}
          onChange={setTab}
          segments={[
            { value: "leave", label: t("Time off") },
            { value: "unavailable", label: t("Can't work") },
            { value: "fix", label: t("Fix hours"), count: waitingFixes || undefined },
          ]}
        />
        {tab === "fix" ? (
          <FixList query={fixes} />
        ) : tab === "unavailable" ? (
          <UnavailableList query={unavailable} />
        ) : work.isPending ? (
          <SkeletonList rows={3} />
        ) : work.isError ? (
          <ErrorState error={work.error} onRetry={() => work.refetch()} />
        ) : (
          work.data.employments.map((e) => <LeaveSection key={e.employmentId} employment={e} showName={work.data.employments.length > 1} />)
        )}
      </VStack>
    </Screen>
  );
}

function LeaveSection({ employment, showName }: { employment: MyWork["employments"][number]; showName: boolean }) {
  const toast = useToast();
  const qc = useQueryClient();
  const days = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 120 }, (_, i) => localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)));
  }, []);
  const [kind, setKind] = useState<(typeof KINDS)[number]["value"]>("annual");
  const [start, setStart] = useState<string | null>(null);
  const [count, setCount] = useState(1);
  const [note, setNote] = useState("");
  const refresh = () => void qc.invalidateQueries({ queryKey: ["employee"] });
  const ask = useMutation({
    mutationFn: () => {
      const [y, m, d] = start!.split("-").map(Number);
      const from = new Date(y!, m! - 1, d!);
      const to = new Date(y!, m! - 1, d! + count);
      return api.post("/employee/leave", { employmentId: employment.employmentId, kind, startsAt: from.toISOString(), endsAt: to.toISOString(), note: note.trim() || undefined });
    },
    onSuccess: () => {
      toast.success(t("Sent to your manager"));
      setStart(null);
      setNote("");
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const withdraw = useMutation({
    mutationFn: (id: string) => api.post(`/employee/leave/${encodeURIComponent(id)}/withdraw`, {}),
    onSuccess: () => {
      toast.success(t("Request withdrawn"));
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <VStack gap={space.lg}>
      <Section title={showName ? `${employment.orgName} · ask for time off` : t("Ask for time off")} footer={t("Your manager approves it. You won't be rostered on approved days.")}>
        <Card>
          <VStack gap={space.md}>
            <ChipBar>
              {KINDS.map((k) => (
                <Chip key={k.value} label={k.label} selected={kind === k.value} onPress={() => setKind(k.value)} />
              ))}
            </ChipBar>
            <Text variant="subhead" weight="600">{t("First day")}</Text>
            <ChipBar>
              {days.map((d) => (
                <Chip key={d} label={dateLabel(d)} selected={start === d} onPress={() => setStart(d === start ? null : d)} />
              ))}
            </ChipBar>
            <Stepper label={t("Days")} value={count} onChange={setCount} min={1} max={30} step={1} />
            <TextField label={t("Note (optional)")} value={note} onChangeText={setNote} maxLength={500} placeholder={t("e.g. Family trip")} />
            <Button label={t("Send request")} icon={Send} loading={ask.isPending} disabled={!start || ask.isPending} onPress={() => ask.mutate()} />
          </VStack>
        </Card>
      </Section>
      <Section title={t("Your requests")}>
        {employment.leave.length ? (
          employment.leave.map((l) => {
            const st = LEAVE_STATUS[l.status] ?? { label: l.status, tone: "neutral" as const };
            const from = new Date(l.startsAt);
            const to = new Date(new Date(l.endsAt).getTime() - 1);
            return (
              <Card key={l.leaveId}>
                <VStack gap={space.xs}>
                  <HStack gap={space.sm} style={{ justifyContent: "space-between", alignItems: "center" }}>
                    <Text variant="headline">{t(KINDS.find((k) => k.value === l.kind)?.label ?? "Time off")}</Text>
                    <Badge label={t(st.label)} tone={st.tone} />
                  </HStack>
                  <Text color="muted" variant="footnote">
                    {dateLabel(localDate(from))}
                    {localDate(from) !== localDate(to) ? ` – ${dateLabel(localDate(to))}` : ""}
                    {l.note ? ` · ${l.note}` : ""}
                    {l.decisionReason ? ` · ${l.decisionReason}` : ""}
                  </Text>
                  {l.status === "pending" ? <Button label={t("Withdraw")} size="small" variant="plain" icon={Undo2} disabled={withdraw.isPending} onPress={() => withdraw.mutate(l.leaveId)} /> : null}
                </VStack>
              </Card>
            );
          })
        ) : (
          <Banner icon={Plane} body={t("No time off requested.")} />
        )}
      </Section>
    </VStack>
  );
}

const FIX_STATUS: Record<string, { label: string; tone: "warning" | "positive" | "danger" | "neutral" }> = {
  pending: { label: "Waiting", tone: "warning" },
  approved: { label: "Fixed", tone: "positive" },
  rejected: { label: "Declined", tone: "danger" },
};

/** Requests to fix hours (forgot to clock out, wrong times) and what the manager said. */
function FixList({ query }: { query: ReturnType<typeof useFixRequests> }) {
  if (query.isPending) return <SkeletonList rows={2} />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const list = query.data.requests;
  return (
    <VStack gap={space.md}>
      <Button label={t("Fix my hours")} icon={Wrench} variant="secondary" onPress={() => router.push("/work/hours/fix")} />
      {!list.length ? (
        <Banner icon={ClockAlert} title={t("Nothing to fix")} body={t("Forgot to clock out, or your times look wrong? Tap Times wrong on a timesheet in Hours, or Fix my hours above.")} />
      ) : (
        list.map((r) => <FixCard key={r.id} r={r} />)
      )}
    </VStack>
  );
}

function FixCard({ r }: { r: FixRequest }) {
  const st = FIX_STATUS[r.status] ?? { label: r.status, tone: "neutral" as const };
  const fmt = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
  return (
    <Card>
      <VStack gap={space.xs}>
        <HStack gap={space.sm} style={{ justifyContent: "space-between", alignItems: "center" }}>
          <Text variant="headline" style={{ flex: 1 }}>
            {r.proposedStartsAt ? `${fmt(r.proposedStartsAt)} – ${r.proposedEndsAt ? new Date(r.proposedEndsAt).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" }) : ""}` : r.orgName}
          </Text>
          <Badge label={t(st.label)} tone={st.tone} />
        </HStack>
        <Text variant="subhead" color="muted">
          {r.reason}
        </Text>
        {r.reviewReason && r.status !== "pending" ? (
          <Text variant="footnote" color={r.status === "rejected" ? "dangerFg" : "muted"}>
            {t("Manager's note: {note}", { note: r.reviewReason })}
          </Text>
        ) : null}
      </VStack>
    </Card>
  );
}
