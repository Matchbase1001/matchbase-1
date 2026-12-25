import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Megaphone } from "lucide-react-native";
import { useState } from "react";
import { api, errorMessage } from "@/api/client";
import { CHAT_KEY } from "@/api/chat";
import { useTeamsOverview } from "@/api/teams";
import { Button, Chip, ChipBar, Screen, Section, Text, TextField, useToast, VStack } from "@/components/ui";
import { useTeamsWorkspace } from "@/lib/area";
import { space } from "@/theme";
import { t } from "@/lib/i18n";

/** Manager: an announcement to everyone at one workspace. It's pinned in the workplace chat and everyone gets a notification. */
export default function Announce() {
  const remembered = useTeamsWorkspace();
  const overview = useTeamsOverview(remembered);
  const list = overview.data?.workspaces ?? [];
  const [ws, setWs] = useState<string | undefined>(undefined);
  const chosen = ws ?? overview.data?.workspace?.id;
  const [body, setBody] = useState("");
  const toast = useToast();
  const qc = useQueryClient();
  const post = useMutation({
    mutationFn: () => api.post<{ conversationId: string }>("/employer/teams/announcements", { workplaceId: chosen, body }),
    onSuccess: () => {
      toast.success(t("Announcement sent"));
      void qc.invalidateQueries({ queryKey: CHAT_KEY });
      router.back();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <Screen>
      <VStack gap={space.lg}>
        <Text color="muted">{t("Everyone at the workspace sees it pinned at the top of their team chat and gets a notification on their phone.")}</Text>
        {list.length > 1 ? (
          <Section title={t("Workspace")}>
            <ChipBar>
              {list.map((w) => (
                <Chip key={w.id} label={w.label} selected={chosen === w.id} onPress={() => setWs(w.id)} />
              ))}
            </ChipBar>
          </Section>
        ) : null}
        <TextField label={t("Announcement")} value={body} onChangeText={setBody} multiline maxLength={2000} placeholder={t("e.g. BTS pop-up briefing at 9am Thursday, wear black. Bring your RSA.")} />
        <Button label={t("Send to everyone")} icon={Megaphone} disabled={!chosen || !body.trim() || post.isPending} loading={post.isPending} onPress={() => post.mutate()} />
      </VStack>
    </Screen>
  );
}
