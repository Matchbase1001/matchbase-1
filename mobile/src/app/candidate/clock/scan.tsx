import { CameraView, useCameraPermissions } from "expo-camera";
import { router, useLocalSearchParams } from "expo-router";
import { CheckCircle2, QrCode, X } from "lucide-react-native";
import { useRef, useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { errorMessage } from "@/api/client";
import { useClockStatus, type ClockEmployment, type Kind } from "@/api/clock";
import { usePunch } from "@/app/candidate/clock";
import { Button, Text, VStack } from "@/components/ui";
import { t } from "@/lib/i18n";
import { space } from "@/theme";

/** The value inside the QR: the raw code, or the link that holds it in `c`. */
function codeFrom(scanned: string): string {
  const m = scanned.match(/[?&]c=([^&#\s]+)/);
  return m ? decodeURIComponent(m[1]!) : scanned.trim();
}

const kindFor = (e: ClockEmployment): Kind => (e.state === "clocked_in" ? "clock_out" : e.state === "on_break" ? "break_end" : "clock_in");

const DONE: Record<Kind, string> = {
  clock_in: "You're clocked in",
  clock_out: "You're clocked out",
  break_start: "Break started",
  break_end: "Break ended",
};

/** Scan the QR code on the workplace tablet to clock in or out. */
export default function ScanClockScreen() {
  const { employmentId } = useLocalSearchParams<{ employmentId?: string }>();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const status = useClockStatus();
  const list = status.data?.employments ?? [];
  const fallback = list.find((e) => e.employmentId === employmentId) ?? list[0];
  const [target, setTarget] = useState<ClockEmployment | undefined>(undefined);
  const employment = target ?? fallback;
  const p = usePunch(employment ?? ({ employmentId: "", orgName: "", roleTitle: "", state: "", lastPunchAt: null, lastPunchKind: null, areas: [] } as ClockEmployment));
  const [done, setDone] = useState<Kind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const handled = useRef(false);

  // After a scan: the code and the job it belongs to, while the person picks what to do.
  const [scanned, setScanned] = useState<{ code: string; employment: ClockEmployment } | null>(null);

  const onScan = (data: string) => {
    if (handled.current || !list.length) return;
    handled.current = true;
    setError(null);
    const code = codeFrom(data);
    // The code starts with the business it belongs to, so the right job is picked.
    const orgId = code.split("~")[0];
    const match = list.find((e) => e.orgId && e.orgId === orgId) ?? employment;
    if (!match) {
      setError(t("You're not on a team yet."));
      return;
    }
    setTarget(match);
    setScanned({ code, employment: match });
  };

  const doPunch = async (kind: Kind, breakPaid?: boolean) => {
    if (!scanned) return;
    setError(null);
    try {
      await p.punchWithCode(kind, scanned.code, breakPaid);
      setDone(kind);
      setScanned(null);
      setTimeout(() => router.back(), 1400);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  /** What this person can do now, from their clock state. */
  const choices = (e: ClockEmployment): { kind: Kind; label: string; breakPaid?: boolean; primary?: boolean }[] =>
    e.state === "clocked_in"
      ? [
          { kind: "clock_out", label: t("Clock out"), primary: true },
          { kind: "break_start", label: t("Start meal break"), breakPaid: false },
          { kind: "break_start", label: t("Start rest break (paid)"), breakPaid: true },
        ]
      : e.state === "on_break"
        ? [{ kind: "break_end", label: t("End break"), primary: true }]
        : [{ kind: "clock_in", label: t("Clock in"), primary: true }];

  const close = (
    <Pressable accessibilityRole="button" accessibilityLabel={t("Close")} hitSlop={12} onPress={() => router.back()} style={[styles.close, { top: insets.top + 12 }]}>
      <X size={24} color="#FFFFFF" />
    </Pressable>
  );

  if (!permission) return <View style={styles.dark} />;
  if (!permission.granted) {
    return (
      <View style={[styles.dark, styles.center, { padding: space.xl }]}>
        {close}
        <VStack gap={space.md} style={{ alignItems: "center" }}>
          <QrCode size={48} color="#FFFFFF" />
          <Text variant="title2" weight="800" style={{ color: "#FFFFFF", textAlign: "center" }}>
            {t("Allow the camera to scan the QR code")}
          </Text>
          <Text style={{ color: "rgba(255,255,255,0.75)", textAlign: "center" }}>{t("Matchbase only uses the camera while this screen is open.")}</Text>
          {permission.canAskAgain ? (
            <Button label={t("Allow camera")} onPress={() => void requestPermission()} />
          ) : (
            <Button label={t("Open settings")} onPress={() => void Linking.openSettings()} />
          )}
        </VStack>
      </View>
    );
  }

  const kind = employment ? kindFor(employment) : "clock_in";
  return (
    <View style={styles.dark}>
      {!done ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={p.busy || error || scanned ? undefined : ({ data }) => onScan(data)}
        />
      ) : null}
      {close}
      <View style={[styles.overlay, { paddingTop: insets.top + 64, paddingBottom: insets.bottom + space.xl }]} pointerEvents="box-none">
        <VStack gap={6} style={{ alignItems: "center" }}>
          <Text variant="title2" weight="800" style={{ color: "#FFFFFF", textAlign: "center" }}>
            {kind === "clock_out" ? t("Scan to clock out") : kind === "break_end" ? t("Scan to end your break") : t("Scan to clock in")}
          </Text>
          <Text style={{ color: "rgba(255,255,255,0.8)", textAlign: "center" }}>{t("Point your camera at the QR code on the tablet.")}</Text>
        </VStack>

        <View style={styles.frame} accessibilityElementsHidden>
          {done ? <CheckCircle2 size={96} color="#34D399" /> : p.busy ? <ActivityIndicator size="large" color="#FFFFFF" /> : null}
        </View>

        <VStack gap={space.sm} style={{ alignSelf: "stretch" }}>
          {scanned && !done && !p.busy ? (
            <VStack gap={space.sm} style={{ backgroundColor: "rgba(4,18,46,0.88)", borderRadius: 22, padding: space.md }}>
              <Text variant="headline" weight="800" style={{ color: "#FFFFFF", textAlign: "center" }}>
                {t("Code scanned · {org}", { org: scanned.employment.orgName })}
              </Text>
              {choices(scanned.employment).map((c) => (
                <Button key={`${c.kind}-${c.label}`} label={c.label} variant={c.primary ? "primary" : "secondary"} onPress={() => void doPunch(c.kind, c.breakPaid)} />
              ))}
              <Button
                label={t("Cancel")}
                variant="plain"
                onPress={() => {
                  setScanned(null);
                  handled.current = false;
                }}
              />
            </VStack>
          ) : null}
          {done ? (
            <Text variant="title3" weight="800" style={{ color: "#FFFFFF", textAlign: "center" }}>
              {t(DONE[done])}
            </Text>
          ) : p.busy ? (
            <Text style={{ color: "#FFFFFF", textAlign: "center" }}>{p.step ?? t("Saving…")}</Text>
          ) : null}
          {error ? (
            <>
              <View style={styles.error} accessibilityRole="alert">
                <Text style={{ color: "#FFFFFF" }}>{error}</Text>
              </View>
              <Button
                label={t("Scan again")}
                onPress={() => {
                  setError(null);
                  setScanned(null);
                  handled.current = false;
                }}
              />
            </>
          ) : null}
        </VStack>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dark: { flex: 1, backgroundColor: "#04122E" },
  center: { alignItems: "center", justifyContent: "center" },
  close: { position: "absolute", right: 18, zIndex: 2, backgroundColor: "rgba(0,0,0,0.35)", borderRadius: 20, padding: 8 },
  overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.xl },
  frame: { width: 250, height: 250, borderRadius: 28, borderWidth: 4, borderColor: "rgba(255,255,255,0.9)", alignItems: "center", justifyContent: "center" },
  error: { backgroundColor: "rgba(229,72,77,0.85)", borderRadius: 14, padding: space.md },
});
