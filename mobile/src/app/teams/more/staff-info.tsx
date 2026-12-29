import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Eye, EyeOff, Users } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { useStaffInfo, type CoworkerVisibility, type StaffInfoOverview } from "@/api/staff";
import { Button, Card, ErrorState, Screen, Section, SkeletonList, Text, TextField, useToast, VStack } from "@/components/ui";
import { useTeamsWorkspace } from "@/lib/area";
import { radius, space, useTheme } from "@/theme";

const MODES: { id: CoworkerVisibility; title: string; body: string; icon: typeof Users }[] = [
  { id: "everyone", title: "Everyone on the shift", body: "Small teams see everyone. Big shifts (over 12 people) show supervisors and their own area, with the rest as counts.", icon: Users },
  { id: "area", title: "Only their own area", body: "Staff see supervisors and people in the same area or role. Good for big events.", icon: Eye },
  { id: "hidden", title: "Don't show", body: "Staff only see their own shift.", icon: EyeOff },
];

/** What staff see on their shift: the address, what to know before they arrive, and who else is working. */
export default function StaffInfoScreen() {
  const q = useStaffInfo();
  const remembered = useTeamsWorkspace();
  return (
    <Screen onRefresh={() => q.refetch()}>
      <VStack gap={space.lg}>
        <Text color="muted" variant="subhead" style={{ paddingHorizontal: space.xs }}>
          Staff see this on each shift in their app, with a Directions button for the address.
        </Text>
        {q.isPending ? <SkeletonList rows={3} /> : null}
        {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : null}
        {q.data?.workplaces
          .slice()
          .sort((a, b) => (a.id === remembered ? -1 : b.id === remembered ? 1 : 0))
          .map((w) => (
            <WorkplaceCard key={`${w.id}:${w.address}:${w.notes}:${w.coworkers}`} w={w} canEdit={q.data.canEdit} showName={q.data.workplaces.length > 1} />
          ))}
      </VStack>
    </Screen>
  );
}

function WorkplaceCard({ w, canEdit, showName }: { w: StaffInfoOverview["workplaces"][number]; canEdit: boolean; showName: boolean }) {
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const [address, setAddress] = useState(w.address);
  const [notes, setNotes] = useState(w.notes);
  const [mode, setMode] = useState<CoworkerVisibility>(w.coworkers);
  const save = useMutation({
    mutationFn: () => api.post("/employer/teams/staff-info", { workplaceId: w.id, address, notes, coworkers: mode }),
    onSuccess: () => {
      toast.success("Saved");
      void qc.invalidateQueries({ queryKey: ["teams", "staff-info"] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const dirty = address !== w.address || notes !== w.notes || mode !== w.coworkers;
  return (
    <Section title={showName ? w.label : undefined}>
      <Card>
        <TextField label="Address" value={address} onChangeText={setAddress} editable={canEdit} placeholder="123 Elizabeth Street, Melbourne VIC 3000" maxLength={200} />
        <TextField
          label="Before you arrive"
          value={notes}
          onChangeText={setNotes}
          editable={canEdit}
          multiline
          maxLength={1000}
          help="Entrance, where to sign in, dress code, what to bring."
          placeholder="Use the staff door on the laneway. Black top and comfy shoes. Bring your water bottle."
        />
        <VStack gap={space.xs}>
          <Text variant="subhead" weight="700">
            Who staff can see on their shift
          </Text>
          {MODES.map((m) => {
            const on = mode === m.id;
            return (
              <Pressable
                key={m.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: on, disabled: !canEdit }}
                disabled={!canEdit}
                onPress={() => setMode(m.id)}
                style={{ flexDirection: "row", gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: on ? 2 : 1, borderColor: on ? colors.primary : colors.border }}
              >
                <m.icon size={20} color={on ? colors.primary : colors.muted} />
                <VStack gap={2} style={{ flex: 1 }}>
                  <Text variant="subhead" weight="700">
                    {m.title}
                  </Text>
                  <Text variant="footnote" color="muted">
                    {m.body}
                  </Text>
                </VStack>
                {on ? <Check size={18} color={colors.primary} /> : <View style={{ width: 18 }} />}
              </Pressable>
            );
          })}
        </VStack>
        {canEdit ? <Button label="Save" icon={Check} loading={save.isPending} disabled={!dirty || save.isPending} onPress={() => save.mutate()} /> : null}
      </Card>
    </Section>
  );
}
