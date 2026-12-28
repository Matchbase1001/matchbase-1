import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { Plus } from "lucide-react-native";
import { useMemo, useState } from "react";
import { api, errorMessage } from "@/api/client";
import { clock, dateLabel, hoursLabel, mondayOf } from "@/api/roster";
import { TEAMS_KEY, useTeamsOverview, useTeamsPeople } from "@/api/teams";
import { Banner, Button, Card, Chip, ChipBar, Screen, Section, Stepper, Text, TextField, useToast, VStack } from "@/components/ui";
import { useActiveWorkspaceId, useTeamsWorkspace } from "@/lib/area";
import { space } from "@/theme";

function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Add one shift. It stays a draft until the week (or the shift) is published. */
export default function NewShift() {
  const params = useLocalSearchParams<{ week?: string }>();
  const toast = useToast();
  const qc = useQueryClient();
  const remembered = useTeamsWorkspace();
  const overview = useTeamsOverview(remembered);
  const ws = useActiveWorkspaceId(overview.data?.workspace?.id);
  const people = useTeamsPeople(ws);
  const monday = params.week ?? mondayOf(new Date());
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(monday, i)), [monday]);
  const [date, setDate] = useState(days[0]!);
  const [start, setStart] = useState(10 * 60);
  const [end, setEnd] = useState(17 * 60);
  const [role, setRole] = useState("Team member");
  const [headcount, setHeadcount] = useState(1);
  const [person, setPerson] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () =>
      api.post<{ shiftId: string }>("/employer/teams/shifts", {
        workplaceId: ws,
        workplaceLabel: overview.data?.workspace?.label ?? "",
        roleTitle: role.trim() || "Team member",
        date,
        startMinutes: start,
        endMinutes: end,
        requiredHeadcount: person ? 1 : headcount,
        employeeId: person ?? undefined,
      }),
    onSuccess: () => {
      toast.success("Shift added as a draft");
      void qc.invalidateQueries({ queryKey: TEAMS_KEY });
      router.back();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const bad = end <= start;
  return (
    <Screen>
      <VStack gap={space.lg}>
        <Section title="Day">
          <ChipBar>
            {days.map((d) => (
              <Chip key={d} label={dateLabel(d)} selected={d === date} onPress={() => setDate(d)} />
            ))}
          </ChipBar>
        </Section>
        <Card>
          <VStack gap={space.sm}>
            <Stepper label="Starts" value={start} onChange={setStart} min={0} max={1410} step={30} format={clock} />
            <Stepper
              label="Ends"
              value={end}
              onChange={setEnd}
              min={30}
              max={start + 16 * 60}
              step={30}
              format={(m) => (m === 1440 ? "midnight" : m > 1440 ? `${clock(m - 1440)} next day` : clock(m))}
            />
            <Text variant="footnote" color={bad ? "dangerFg" : "muted"}>
              {bad ? "The end must be after the start." : `${hoursLabel(end - start)} long${end > 1440 ? ", overnight" : ""}. Breaks are added from your workplace award.`}
            </Text>
            <TextField label="Shift title" value={role} onChangeText={setRole} maxLength={120} />
            {!person ? <Stepper label="People needed" value={headcount} onChange={setHeadcount} min={1} max={50} step={1} /> : null}
          </VStack>
        </Card>
        <Section title="Give it to someone (optional)" footer="They're asked to accept it. Leave empty to fill it later.">
          <ChipBar>
            <Chip label="Leave open" selected={!person} onPress={() => setPerson(null)} />
            {(people.data?.people ?? [])
              .filter((p) => p.status === "active")
              .map((p) => (
                <Chip key={p.id} label={p.name} selected={person === p.id} onPress={() => setPerson(p.id)} />
              ))}
          </ChipBar>
        </Section>
        {!ws ? <Banner tone="warning" body="Create a workspace first." /> : null}
        <Button label="Add shift" icon={Plus} loading={save.isPending} disabled={bad || !ws || save.isPending} onPress={() => save.mutate()} />
      </VStack>
    </Screen>
  );
}
