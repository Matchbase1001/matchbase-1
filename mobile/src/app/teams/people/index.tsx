import { useMutation } from "@tanstack/react-query";
import { router } from "expo-router";
import { Link2, UserRound } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Share } from "react-native";
import { api, errorMessage } from "@/api/client";
import { hoursLabel } from "@/api/roster";
import { useTeamsOverview, useTeamsPeople } from "@/api/teams";
import { Banner, Button, ErrorState, ListRow, Screen, Section, SkeletonList, TextField, useToast, VStack } from "@/components/ui";
import { useActiveWorkspaceId, useTeamsWorkspace } from "@/lib/area";
import { space } from "@/theme";

export default function TeamsPeople() {
  const toast = useToast();
  const remembered = useTeamsWorkspace();
  const overview = useTeamsOverview(remembered);
  const ws = useActiveWorkspaceId(overview.data?.workspace?.id);
  const query = useTeamsPeople(ws);
  const [search, setSearch] = useState("");
  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (query.data?.people ?? []).filter((p) => !q || p.name.toLowerCase().includes(q) || p.roleTitle.toLowerCase().includes(q));
  }, [query.data, search]);
  const invite = useMutation({
    mutationFn: () => api.post<{ url: string }>("/employer/teams/invite", { workplaceId: ws }),
    onSuccess: async (r) => {
      try {
        await Share.share({ message: `Join our team on Matchbase: ${r.url}`, url: r.url });
      } catch {
        toast.success(r.url);
      }
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <Screen onRefresh={() => query.refetch()}>
      <VStack gap={space.lg}>
        {ws ? (
          <Button label="Invite someone to the team" icon={Link2} variant="secondary" loading={invite.isPending} onPress={() => invite.mutate()} />
        ) : (
          <Banner tone="warning" body="Create a workspace on the Home tab before inviting staff." />
        )}
        <TextField label="Search" value={search} onChangeText={setSearch} placeholder="Name or role" autoCorrect={false} />
        {query.isPending ? <SkeletonList rows={5} /> : null}
        {query.isError ? <ErrorState error={query.error} onRetry={() => query.refetch()} /> : null}
        <Section title={`${list.length} ${list.length === 1 ? "employee" : "employees"}`} footer="Employees you hire through Matchbase join here automatically, with the details from their application.">
          {list.map((p) => {
            const range = p.minWeeklyHours != null || p.maxWeeklyHours != null ? ` · ${p.minWeeklyHours ?? 0}–${p.maxWeeklyHours ?? "∞"}h` : "";
            return (
              <ListRow
                key={p.id}
                title={p.name}
                subtitle={`${p.roleTitle} · ${p.typeLabel}${range} · ${hoursLabel(p.weekPaidMinutes)} this week${p.status === "onboarding" ? " · new starter" : ""}${p.hasLogin ? "" : " · not signed up yet"}${p.reliability?.score != null ? ` · reliability ${p.reliability.score}` : ""}`}
                icon={UserRound}
                onPress={() => router.push(`/teams/people/${p.id}`)}
              />
            );
          })}
        </Section>
      </VStack>
    </Screen>
  );
}
