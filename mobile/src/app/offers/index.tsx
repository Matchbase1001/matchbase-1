import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileSignature } from "lucide-react-native";
import { useState } from "react";
import { Alert, Switch } from "react-native";
import { api, errorMessage } from "@/api/client";
import { OFFERS_KEY, type MyOffer, useMyOffers } from "@/api/offers";
import { Banner, Button, Card, ErrorState, HStack, Screen, Section, SkeletonList, Text, TextField, useToast, VStack } from "@/components/ui";
import { space } from "@/theme";
import { t } from "@/lib/i18n";

/** Accept a job offer and sign the contract on the phone. */
export default function Offers() {
  const q = useMyOffers();
  return (
    <Screen onRefresh={() => q.refetch()}>
      <VStack gap={space.lg}>
        {q.isPending ? <SkeletonList rows={3} /> : null}
        {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : null}
        {q.data && !q.data.offers.length ? <Banner icon={FileSignature} title={t("No offers yet")} body={t("When an employer offers you a job it shows up here to accept and sign.")} /> : null}
        {q.data?.offers.map((o) => <OfferCard key={o.offerId} offer={o} />)}
      </VStack>
    </Screen>
  );
}

function OfferCard({ offer: o }: { offer: MyOffer }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: OFFERS_KEY });
    void qc.invalidateQueries({ queryKey: ["work"] });
  };
  const respond = useMutation({
    mutationFn: (accept: boolean) => api.post(`/candidate/offers/${o.offerId}/respond`, { revision: o.revision, accept }),
    onSuccess: (_d, accept) => {
      toast.success(accept ? t("Offer accepted. Your contract comes next.") : t("Offer declined"));
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const sign = useMutation({
    mutationFn: () => api.post(`/candidate/contracts/${o.contract!.contractId}/sign`, { typedName: name.trim(), consent: true }),
    onSuccess: () => {
      toast.success(t("Signed. Welcome to the team!"));
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const contract = o.contract;
  return (
    <Section title={`${o.orgName} · ${o.jobTitle}`}>
      <Card>
        <VStack gap={space.sm}>
          <Text variant="headline">{o.roleTitle}</Text>
          <Text variant="footnote" color="muted">
            {[o.workplaceLabel, `${t("Starts")} ${o.startDate}`, o.hoursPerWeek ? `${o.hoursPerWeek} ${t("h/week")}` : null, o.payRateCents ? `$${(o.payRateCents / 100).toFixed(2)}/hour` : null].filter(Boolean).join(" · ")}
          </Text>
          {o.status === "issued" ? (
            <HStack gap={space.sm}>
              <Button label={t("Accept offer")} onPress={() => respond.mutate(true)} loading={respond.isPending} />
              <Button
                label={t("Decline")}
                variant="secondary"
                onPress={() => Alert.alert(t("Decline this offer?"), "The employer will be told.", [{ text: t("Cancel"), style: "cancel" }, { text: t("Decline"), style: "destructive", onPress: () => respond.mutate(false) }])}
              />
            </HStack>
          ) : (
            <Text variant="footnote">{`${t("Offer")}: ${t(o.status)}`}</Text>
          )}
          {o.status === "accepted" && !contract ? <Text variant="footnote" color="muted">{t("Waiting for your employer to send the contract.")}</Text> : null}
          {contract ? (
            <VStack gap={space.sm}>
              <Text variant="subhead">{t("Contract")}</Text>
              <Text variant="caption">{contract.content}</Text>
              {contract.status === "issued" ? (
                <VStack gap={space.sm}>
                  <TextField label={t("Type your full name to sign")} value={name} onChangeText={setName} autoCapitalize="words" />
                  <HStack gap={space.sm}>
                    <Switch value={agree} onValueChange={setAgree} />
                    <Text variant="footnote" style={{ flex: 1 }}>{t("I have read this contract and agree to sign it electronically.")}</Text>
                  </HStack>
                  <Button label={t("Sign contract")} disabled={!agree || name.trim().length < 2} loading={sign.isPending} onPress={() => sign.mutate()} />
                </VStack>
              ) : (
                <Text variant="footnote">{`${t("Contract")}: ${t(contract.status)}`}</Text>
              )}
            </VStack>
          ) : null}
        </VStack>
      </Card>
    </Section>
  );
}
