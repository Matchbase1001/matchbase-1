import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckSquare, ListPlus, Square, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { CHECKLISTS_KEY, useChecklists } from "@/api/checklists";
import { useTeamsOverview } from "@/api/teams";
import { useAuth } from "@/auth/auth-provider";
import { Banner, Button, Card, ErrorState, HStack, Screen, Section, SkeletonList, Text, TextField, useToast, VStack } from "@/components/ui";
import { useTeamsWorkspace } from "@/lib/area";
import { space, useTheme } from "@/theme";
import { locale, t } from "@/lib/i18n";

const time = (iso: string) => new Date(iso).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" });

/** Today's checklists: staff tick items; managers also create and remove checklists. */
export default function Checklists() {
  const { state } = useAuth();
  const isEmployer = state.status === "signedIn" && state.mode === "employer";
  const remembered = useTeamsWorkspace();
  const overview = useTeamsOverview(isEmployer ? remembered : undefined);
  const ws = isEmployer ? overview.data?.workspace?.id : undefined;
  const q = useChecklists(ws);
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [items, setItems] = useState("");
  const refresh = () => void qc.invalidateQueries({ queryKey: CHECKLISTS_KEY });
  const tick = useMutation({
    mutationFn: (a: { id: string; index: number; done: boolean }) => api.post(`/teams/checklists/${a.id}/tick`, { index: a.index, done: a.done }),
    onSuccess: refresh,
    onError: (err) => toast.error(errorMessage(err)),
  });
  const create = useMutation({
    mutationFn: () => api.post("/employer/teams/checklists", { workplaceId: ws, title, items: items.split("\n") }),
    onSuccess: () => {
      setTitle("");
      setItems("");
      toast.success(t("Checklist added"));
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const remove = useMutation({ mutationFn: (id: string) => api.post(`/employer/teams/checklists/${id}/delete`, {}), onSuccess: refresh });
  const d = q.data;
  return (
    <Screen onRefresh={() => q.refetch()}>
      <VStack gap={space.lg}>
        {q.isPending ? <SkeletonList rows={4} /> : null}
        {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : null}
        {d && !d.checklists.length ? (
          <Banner
            icon={CheckSquare}
            title={t("No checklists yet")}
            body={d.canManage ? t("Add your opening and closing duties below. Your team ticks them off each day.") : t("Your manager hasn't added any checklists yet.")}
          />
        ) : null}
        {d?.checklists.map((c) => (
          <Section key={c.id} title={`${c.title} · ${c.doneCount}/${c.items.length} today`}>
            <Card>
              <VStack gap={space.sm}>
                {c.items.map((it, i) => (
                  <Pressable
                    key={i}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: !!it.done }}
                    accessibilityLabel={it.text}
                    onPress={() => tick.mutate({ id: c.id, index: i, done: !it.done })}
                    style={{ flexDirection: "row", gap: space.sm, alignItems: "flex-start", paddingVertical: 4 }}
                  >
                    {it.done ? <CheckSquare color={colors.positiveFg} size={22} /> : <Square color={colors.muted} size={22} />}
                    <View style={{ flex: 1 }}>
                      <Text style={it.done ? { textDecorationLine: "line-through", color: colors.muted } : undefined}>{it.text}</Text>
                      {it.done ? <Text variant="caption" color="muted">{`${it.done.by} · ${time(it.done.at)}`}</Text> : null}
                    </View>
                  </Pressable>
                ))}
                {d.canManage ? (
                  <Button
                    label={t("Remove checklist")}
                    variant="plain"
                    size="small"
                    icon={Trash2}
                    onPress={() =>
                      Alert.alert(t("Remove this checklist?"), c.title, [
                        { text: t("Keep"), style: "cancel" },
                        { text: t("Remove"), style: "destructive", onPress: () => remove.mutate(c.id) },
                      ])
                    }
                  />
                ) : null}
              </VStack>
            </Card>
          </Section>
        ))}
        {d?.canManage && ws ? (
          <Section title={t("New checklist")}>
            <Card>
              <VStack gap={space.sm}>
                <TextField label={t("Name")} value={title} onChangeText={setTitle} placeholder={t("e.g. Opening")} maxLength={80} />
                <TextField label={t("Items, one per line")} value={items} onChangeText={setItems} multiline placeholder={"Count the till float\nTurn on lights and music\nCheck the album wall is full"} />
                <HStack>
                  <Button label={t("Add checklist")} icon={ListPlus} disabled={!title.trim() || !items.trim() || create.isPending} loading={create.isPending} onPress={() => create.mutate()} />
                </HStack>
              </VStack>
            </Card>
          </Section>
        ) : null}
      </VStack>
    </Screen>
  );
}
