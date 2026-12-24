import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Location from "expo-location";
import { router } from "expo-router";
import { Crosshair, MapPin } from "lucide-react-native";
import { useState } from "react";
import { Linking } from "react-native";
import { api, errorMessage } from "@/api/client";
import { TEAMS_KEY, useTeamsOverview } from "@/api/teams";
import { Banner, Button, Card, Screen, SkeletonList, Stepper, Text, useToast, VStack } from "@/components/ui";
import { useTeamsWorkspace } from "@/lib/area";
import { space } from "@/theme";

/** Set where staff can clock in: stand in the store and use this phone's location. */
export default function ClockArea() {
  const toast = useToast();
  const qc = useQueryClient();
  const remembered = useTeamsWorkspace();
  const overview = useTeamsOverview(remembered);
  const w = overview.data?.workspace;
  const [radius, setRadius] = useState<number | null>(null);
  const [fix, setFix] = useState<{ latitude: number; longitude: number; accuracy: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [denied, setDenied] = useState(false);
  const save = useMutation({
    mutationFn: () => api.post(`/employer/teams/workspaces/${w!.id}/clock-area`, { latitude: fix!.latitude, longitude: fix!.longitude, radiusM: radius ?? w?.clockArea?.radiusM ?? 500 }),
    onSuccess: () => {
      toast.success("Clock-in area saved");
      void qc.invalidateQueries({ queryKey: TEAMS_KEY });
      router.back();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  if (!w) {
    return (
      <Screen>
        <SkeletonList rows={2} />
      </Screen>
    );
  }
  const r = radius ?? w.clockArea?.radiusM ?? 500;
  async function locate() {
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== "granted") {
        setDenied(true);
        return;
      }
      const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest });
      setFix({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: Math.round(p.coords.accuracy ?? 0) });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLocating(false);
    }
  }
  return (
    <Screen>
      <VStack gap={space.lg}>
        <Text variant="title3">{w.label}</Text>
        <Text color="muted">Staff can only clock in and out inside this circle. Stand inside the store, then use this phone&apos;s location.</Text>
        {w.clockArea ? (
          <Banner icon={MapPin} tone="positive" body={`Currently ${w.clockArea.radiusM} m around ${w.clockArea.latitude.toFixed(5)}, ${w.clockArea.longitude.toFixed(5)}.`} />
        ) : (
          <Banner tone="warning" body="Not set yet, so staff can clock in from anywhere." />
        )}
        <Card>
          <VStack gap={space.sm}>
            <Button label={fix ? "Use my location again" : "Use my location"} icon={Crosshair} variant="secondary" loading={locating} onPress={() => void locate()} />
            {fix ? (
              <Text variant="footnote">
                {fix.latitude.toFixed(5)}, {fix.longitude.toFixed(5)} · accurate to about {fix.accuracy} m
              </Text>
            ) : null}
            <Stepper label="Radius" value={r} onChange={setRadius} min={50} max={2000} step={50} format={(m) => `${m} m`} />
          </VStack>
        </Card>
        {denied ? <Button label="Allow location in Settings" variant="plain" onPress={() => Linking.openSettings()} /> : null}
        <Button label="Save clock-in area" icon={MapPin} loading={save.isPending} disabled={!fix || save.isPending} onPress={() => save.mutate()} />
      </VStack>
    </Screen>
  );
}
