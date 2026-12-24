import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plane, Send, Undo2 } from "lucide-react-native";
import { useMemo, useState } from "react";
import { api, errorMessage } from "@/api/client";
import { dateLabel, localDate, useUnavailable } from "@/api/roster";
import { useMyWork, type MyWork } from "@/api/teams";
import { UnavailableList } from "@/components/work/shift-lists";
import { Badge, Banner, Button, Card, Chip, ChipBar, ErrorState, HStack, Screen, SegmentedControl, Section, SkeletonList, Stepper, Text, TextField, useToast, VStack } from "@/components/ui";
import { space } from "@/theme";

type Tab = "leave" | "unavailable";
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
  const [tab, setTab] = useState<Tab>("leave");
  const work = useMyWork();
  const unavailable = useUnavailable();
  return (
    <Screen onRefresh={() => Promise.all([work.refetch(), unavailable.refetch()])}>
      <VStack gap={space.lg}>
        <SegmentedControl<Tab>
          accessibilityLabel="Time off or dates you can't work"
          value={tab}
          onChange={setTab}
          segments={[
            { value: "leave", label: "Time off" },
            { value: "unavailable", label: "Can't work" },
          ]}
        />
        {tab === "unavailable" ? (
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
      toast.success("Sent to your manager");
      setStart(null);
      setNote("");
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const withdraw = useMutation({
    mutationFn: (id: string) => api.post(`/employee/leave/${encodeURIComponent(id)}/withdraw`, {}),
    onSuccess: () => {
      toast.success("Request withdrawn");
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <VStack gap={space.lg}>
      <Section title={showName ? `${employment.orgName} · ask for time off` : "Ask for time off"} footer="Your manager approves it. You won't be rostered on approved days.">
        <Card>
          <VStack gap={space.md}>
            <ChipBar>
              {KINDS.map((k) => (
                <Chip key={k.value} label={k.label} selected={kind === k.value} onPress={() => setKind(k.value)} />
              ))}
            </ChipBar>
            <Text variant="subhead" weight="600">
              First day
            </Text>
            <ChipBar>
              {days.map((d) => (
                <Chip key={d} label={dateLabel(d)} selected={start === d} onPress={() => setStart(d === start ? null : d)} />
              ))}
            </ChipBar>
            <Stepper label="Days" value={count} onChange={setCount} min={1} max={30} step={1} />
            <TextField label="Note (optional)" value={note} onChangeText={setNote} maxLength={500} placeholder="e.g. Family trip" />
            <Button label="Send request" icon={Send} loading={ask.isPending} disabled={!start || ask.isPending} onPress={() => ask.mutate()} />
          </VStack>
        </Card>
      </Section>
      <Section title="Your requests">
        {employment.leave.length ? (
          employment.leave.map((l) => {
            const st = LEAVE_STATUS[l.status] ?? { label: l.status, tone: "neutral" as const };
            const from = new Date(l.startsAt);
            const to = new Date(new Date(l.endsAt).getTime() - 1);
            return (
              <Card key={l.leaveId}>
                <VStack gap={space.xs}>
                  <HStack gap={space.sm} style={{ justifyContent: "space-between", alignItems: "center" }}>
                    <Text variant="headline">{KINDS.find((k) => k.value === l.kind)?.label ?? "Time off"}</Text>
                    <Badge label={st.label} tone={st.tone} />
                  </HStack>
                  <Text color="muted" variant="footnote">
                    {dateLabel(localDate(from))}
                    {localDate(from) !== localDate(to) ? ` – ${dateLabel(localDate(to))}` : ""}
                    {l.note ? ` · ${l.note}` : ""}
                    {l.decisionReason ? ` · ${l.decisionReason}` : ""}
                  </Text>
                  {l.status === "pending" ? <Button label="Withdraw" size="small" variant="plain" icon={Undo2} disabled={withdraw.isPending} onPress={() => withdraw.mutate(l.leaveId)} /> : null}
                </VStack>
              </Card>
            );
          })
        ) : (
          <Banner icon={Plane} body="No time off requested." />
        )}
      </Section>
    </VStack>
  );
}
