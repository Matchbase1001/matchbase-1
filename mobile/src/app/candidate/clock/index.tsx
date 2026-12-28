import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Location from "expo-location";
import { router } from "expo-router";
import { Clock, LogIn, LogOut, MapPin, Coffee, QrCode } from "lucide-react-native";
import { useState } from "react";
import { Linking, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { CLOCK_KEY, useClockStatus, type ClockEmployment, type ClockStatus, type Kind } from "@/api/clock";
import { Banner, Button, Card, ErrorState, HStack, Screen, Section, SkeletonList, Text, useToast, VStack } from "@/components/ui";
import { space } from "@/theme";

const STATE_LABEL: Record<string, string> = {
  not_started: "Not clocked in",
  clocked_out: "Not clocked in",
  clocked_in: "Clocked in",
  on_break: "On a break",
};

function newOpId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  return c?.randomUUID ? c.randomUUID() : `m_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/** The phone's current position, or why there isn't one. Never throws. */
async function currentPosition(): Promise<{ location?: { latitude: number; longitude: number; accuracyM: number }; locationError?: string }> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== "granted") return { locationError: "permission_denied" };
    const fix = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 15_000)),
    ]);
    if (!fix) return { locationError: "timeout" };
    return { location: { latitude: fix.coords.latitude, longitude: fix.coords.longitude, accuracyM: Math.max(0, fix.coords.accuracy ?? 0) } };
  } catch {
    return { locationError: "unavailable" };
  }
}

export default function ClockScreen() {
  const query = useClockStatus();
  return (
    <Screen onRefresh={() => query.refetch()}>
      <ClockContent />
    </Screen>
  );
}

/** Clock in and out for each workplace. Shared by the Clock screen and the Work tab. */
export function ClockContent() {
  const query = useClockStatus();
  if (query.isPending) return <SkeletonList rows={2} />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const list = query.data.employments;
  if (list.length === 0) {
    return (
      <Banner icon={Clock} title="You're not on a team yet" body="When an employer adds you with this email, your clock appears here. Pull down to check again." />
    );
  }
  return (
    <VStack gap={space.lg}>
      {list.map((e) => (
        <EmploymentClock key={e.employmentId} employment={e} />
      ))}
    </VStack>
  );
}

/** Clock in, out and breaks for one employment: location check, saving, toasts, the last error. */
export function usePunch(e: ClockEmployment) {
  const toast = useToast();
  const qc = useQueryClient();
  const [step, setStep] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const permDenied = !!lastError?.toLowerCase().includes("location is turned off");

  const punch = useMutation({
    mutationFn: async (args: { kind: Kind; breakPaid?: boolean; kioskCode?: string }) => {
      const needsFix = args.kind === "clock_in" || args.kind === "clock_out";
      setStep(needsFix ? "Checking your location…" : "Saving…");
      const where = needsFix ? await currentPosition() : {};
      setStep("Saving…");
      return api.post<ClockStatus>("/employee/clock", {
        employmentId: e.employmentId,
        kind: args.kind,
        clientOpId: newOpId(),
        deviceAt: new Date().toISOString(),
        breakPaid: args.breakPaid,
        ...(args.kioskCode ? { kioskCode: args.kioskCode } : {}),
        ...where,
      });
    },
    onSuccess: (data, args) => {
      setLastError(null);
      qc.setQueryData(CLOCK_KEY, { employments: data.employments });
      toast.success(args.kind === "clock_in" ? "Clocked in" : args.kind === "clock_out" ? "Clocked out. Your timesheet was sent for approval." : args.kind === "break_start" ? "Break started" : "Break ended");
    },
    onError: (err) => {
      const msg = errorMessage(err);
      setLastError(msg);
      toast.error(msg);
    },
    onSettled: () => setStep(null),
  });
  return {
    punch: (kind: Kind, breakPaid?: boolean) => punch.mutate({ kind, breakPaid }),
    /** Clock in or out with a code scanned from the workplace tablet. Resolves when saved. */
    punchWithCode: (kind: Kind, kioskCode: string, breakPaid?: boolean) => punch.mutateAsync({ kind, kioskCode, breakPaid }),
    busy: punch.isPending,
    step,
    lastError,
    permDenied,
  };
}

export function EmploymentClock({ employment: e }: { employment: ClockEmployment }) {
  const p = usePunch(e);
  const punch = { mutate: (a: { kind: Kind; breakPaid?: boolean }) => p.punch(a.kind, a.breakPaid) };
  const { busy, step, lastError, permDenied } = p;
  const inShift = e.state === "clocked_in";
  const onBreak = e.state === "on_break";
  const area = e.areas[0];
  const since = e.lastPunchAt ? new Date(e.lastPunchAt).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" }) : null;

  return (
    <Section title={e.orgName}>
      <Card>
        <VStack gap={space.md}>
          <HStack gap={space.sm} style={{ alignItems: "center" }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: inShift ? "#16a34a" : onBreak ? "#d97706" : "#94a3b8" }} />
            <Text variant="headline">{STATE_LABEL[e.state] ?? e.state}</Text>
            {since && (inShift || onBreak) ? <Text color="muted">since {since}</Text> : null}
          </HStack>
          <Text color="muted" variant="subhead">
            {e.roleTitle}
          </Text>
          {area ? (
            <HStack gap={space.xs} style={{ alignItems: "center" }}>
              <MapPin size={14} color="#64748b" />
              <Text color="muted" variant="footnote">
                Clock in and out within {area.radiusM} m of {area.label}
              </Text>
            </HStack>
          ) : null}

          {(e.clockMethod ?? "location") !== "location" && !onBreak ? (
            <Button
              label={inShift ? "Scan QR code to clock out" : "Scan QR code to clock in"}
              icon={QrCode}
              variant={e.clockMethod === "scan" ? "primary" : "secondary"}
              disabled={busy}
              onPress={() => router.push({ pathname: "/candidate/clock/scan", params: { employmentId: e.employmentId } })}
            />
          ) : null}
          {!inShift && !onBreak && e.clockMethod !== "scan" ? (
            <Button label={busy ? (step ?? "…") : "Clock in"} icon={LogIn} loading={busy} disabled={busy} onPress={() => punch.mutate({ kind: "clock_in" })} />
          ) : null}
          {inShift ? (
            <VStack gap={space.sm}>
              {e.clockMethod !== "scan" ? (
                <Button label={busy ? (step ?? "…") : "Clock out"} icon={LogOut} loading={busy} disabled={busy} onPress={() => punch.mutate({ kind: "clock_out" })} />
              ) : null}
              <Button label="Start meal break (unpaid)" variant="secondary" icon={Coffee} disabled={busy} onPress={() => punch.mutate({ kind: "break_start", breakPaid: false })} />
              <Button label="Start rest break (paid)" variant="plain" disabled={busy} onPress={() => punch.mutate({ kind: "break_start", breakPaid: true })} />
            </VStack>
          ) : null}
          {onBreak ? <Button label="End break" icon={Coffee} loading={busy} disabled={busy} onPress={() => punch.mutate({ kind: "break_end" })} /> : null}

          {lastError ? <Banner tone="danger" body={lastError} /> : null}
          {permDenied ? <Button label="Open location settings" variant="secondary" onPress={() => Linking.openSettings()} /> : null}
        </VStack>
      </Card>
    </Section>
  );
}
