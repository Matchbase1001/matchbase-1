import type { MarketplaceMode, PrivacyResponse, SetConsentRequest } from "@contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Pause, ShieldCheck, Trash } from "lucide-react-native";
import { Alert } from "react-native";
import { api, errorMessage } from "@/api/client";
import { keys, usePrivacy } from "@/api/queries";
import { Badge, Banner, Button, Card, ErrorState, ListRow, Screen, Section, SegmentedControl, SkeletonList, SwitchRow, Text, useToast } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { haptic } from "@/lib/haptics";

const MODE_ICON = { visible: Eye, paused: Pause, hidden: EyeOff } as const;

export default function Privacy() {
  const query = usePrivacy();
  const queryClient = useQueryClient();
  const toast = useToast();
  const update = (data: PrivacyResponse) => {
    queryClient.setQueryData(keys.candidate.privacy, data);
    void queryClient.invalidateQueries({ queryKey: keys.candidate.dashboard });
  };

  const marketplace = useMutation({
    mutationFn: (mode: MarketplaceMode) => api.put<PrivacyResponse>("/candidate/privacy/marketplace", { mode }),
    onSuccess: (data) => {
      update(data);
      toast.success(data.marketplace.mode === "visible" ? "Employers can now discover your anonymised profile." : data.marketplace.mode === "paused" ? "Marketplace visibility paused." : "Marketplace visibility turned off.");
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const consent = useMutation({
    mutationFn: (body: SetConsentRequest) => api.post<PrivacyResponse>("/candidate/privacy/consents", body),
    onSuccess: (data) => {
      update(data);
      toast.success("Consent updated. It's recorded in your history below.");
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const deletion = useMutation({
    mutationFn: () => api.post<{ message?: string }>("/candidate/privacy/deletion-request"),
    onSuccess: (res) => {
      toast.success(res.message ?? "Deletion requested.");
      return queryClient.invalidateQueries({ queryKey: keys.candidate.privacy });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  if (query.isPending) {
    return (
      <Screen>
        <SkeletonList rows={3} />
      </Screen>
    );
  }
  if (query.isError) {
    return (
      <Screen>
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      </Screen>
    );
  }
  const p = query.data;

  const chooseMode = (mode: MarketplaceMode) => {
    if (mode !== "visible") return marketplace.mutate(mode);
    haptic.warning();
    Alert.alert(
      "Make your profile discoverable?",
      "Employers on Matchbase will see an anonymised preview (no name, contact details or exact location) and can invite you to apply. You can pause or turn this off at any time.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Turn on", onPress: () => marketplace.mutate("visible") },
      ],
    );
  };

  return (
    <Screen onRefresh={() => query.refetch()}>
      {p.pendingDeletion ? <Banner tone="warning" title="Deletion requested" body="Marketplace discovery has stopped. Your deletion request is being processed manually." /> : null}

      <Card>
        <Text variant="headline" accessibilityRole="header">
          Marketplace visibility
        </Text>
        <Text variant="footnote" color="muted">
          Off unless you turn it on. Applying to a job never makes you discoverable.
        </Text>
        <SegmentedControl
          accessibilityLabel="Marketplace visibility"
          value={p.marketplace.mode}
          onChange={chooseMode}
          segments={[
            { value: "hidden", label: "Off" },
            { value: "paused", label: "Paused" },
            { value: "visible", label: "On" },
          ]}
        />
        <Banner tone={p.marketplace.mode === "visible" ? "intelligence" : "neutral"} icon={MODE_ICON[p.marketplace.mode]} body={p.marketplace.explanation} />
      </Card>

      <Section title="Consents" footer="Processing your applications is required to apply and can't be withdrawn here; withdraw an application instead.">
        <SwitchRow
          title="Clarifying questions from employers"
          subtitle="Lets employers you applied to ask short follow-up questions."
          value={p.consents.clarificationMessages}
          disabled={consent.isPending}
          onValueChange={(granted) => consent.mutate({ type: "clarification_messages", granted })}
        />
        <SwitchRow title="Product news by email" subtitle="Occasional updates about Matchbase." value={p.consents.marketingEmail} disabled={consent.isPending} onValueChange={(granted) => consent.mutate({ type: "marketing_email", granted })} />
      </Section>

      <Section title="Consent history">
        {p.history.length ? (
          p.history.map((h) => (
            <ListRow key={h.id} title={h.typeLabel} subtitle={`${formatDate(h.at)} · ${h.context}`}>
              <Badge label={h.granted ? "Given" : "Withdrawn"} tone={h.granted ? "positive" : "neutral"} />
            </ListRow>
          ))
        ) : (
          <ListRow title="No consent changes yet" />
        )}
      </Section>

      {p.accessLog.length ? (
        <Section title="Who viewed your information">
          {p.accessLog.map((a) => (
            <ListRow key={a.id} title={a.orgName} subtitle={`${a.purposeLabel} · ${formatDate(a.at)}`} icon={ShieldCheck} iconTone="muted" />
          ))}
        </Section>
      ) : null}

      {!p.pendingDeletion ? (
        <Button
          label="Request account deletion"
          variant="destructive"
          icon={Trash}
          loading={deletion.isPending}
          onPress={() => {
            haptic.warning();
            Alert.alert("Request account deletion?", "Marketplace discovery stops immediately. The deletion itself is processed manually by the Matchbase team.", [
              { text: "Cancel", style: "cancel" },
              { text: "Request deletion", style: "destructive", onPress: () => deletion.mutate() },
            ]);
          }}
        />
      ) : null}
    </Screen>
  );
}
