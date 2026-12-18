import type { ScheduleInterviewRequest } from "@contracts";
import { formatMinutes, minutesToInput } from "@domain/time";
import type { InterviewFormat } from "@domain/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { CalendarClock } from "lucide-react-native";
import { useMemo, useState } from "react";
import { api, ApiError, errorMessage } from "@/api/client";
import { keys, useApplicationDetail } from "@/api/queries";
import { useSession } from "@/auth/auth-provider";
import { Banner, Button, Card, Chip, ChipBar, HStack, Screen, SkeletonList, Stepper, Text, TextField, useToast, VStack } from "@/components/ui";
import { space } from "@/theme";

const FORMATS: { value: InterviewFormat; label: string; placeholder: string }[] = [
  { value: "video", label: "Video call", placeholder: "Meeting link" },
  { value: "phone", label: "Phone", placeholder: "Who calls whom, or a number" },
  { value: "onsite", label: "In person", placeholder: "Address and where to go" },
];

/** Next 14 calendar days in the organisation's time zone, as YYYY-MM-DD with a short label. */
function upcomingDays(timeZone: string) {
  return Array.from({ length: 14 }, (_, i) => {
    const d = new Date(Date.now() + (i + 1) * 86_400_000);
    let iso: string;
    let label: string;
    try {
      iso = d.toLocaleDateString("en-CA", { timeZone });
      label = d.toLocaleDateString("en-AU", { timeZone, weekday: "short", day: "numeric", month: "short" });
    } catch {
      iso = d.toISOString().slice(0, 10);
      label = d.toDateString().slice(0, 10);
    }
    return { iso, label };
  });
}

export default function ScheduleInterview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useSession();
  const query = useApplicationDetail(id);
  const queryClient = useQueryClient();
  const toast = useToast();
  const tz = query.data?.timezone ?? "UTC";
  const days = useMemo(() => upcomingDays(tz), [tz]);
  const [day, setDay] = useState<string | null>(null);
  const [time, setTime] = useState(10 * 60);
  const [duration, setDuration] = useState(30);
  const [format, setFormat] = useState<InterviewFormat>("video");
  const [location, setLocation] = useState("");
  const [interviewers, setInterviewers] = useState<string[] | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const chosenDay = day ?? days[0].iso;
  const selectedInterviewers = interviewers ?? (query.data?.interviewers.some((i) => i.id === me.user.id) ? [me.user.id] : []);

  const schedule = useMutation({
    mutationFn: () => {
      const body: ScheduleInterviewRequest = { local: `${chosenDay}T${minutesToInput(time)}`, durationMinutes: duration, format, locationOrLink: location.trim(), interviewerIds: selectedInterviewers };
      return api.post<{ id: string; message: string }>(`/employer/applications/${encodeURIComponent(id)}/interviews`, body);
    },
    onSuccess: async (res) => {
      toast.success(res.message);
      await queryClient.invalidateQueries({ queryKey: keys.employer.all });
      router.back();
    },
    onError: (err) => {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      setError(errorMessage(err));
    },
  });

  if (!query.data) {
    return (
      <Screen>
        <SkeletonList rows={3} />
      </Screen>
    );
  }
  const a = query.data;
  const fmt = FORMATS.find((f) => f.value === format)!;

  return (
    <Screen>
      <Text variant="subhead" color="muted">
        Propose a time to {a.candidate.name}. They can confirm or ask for another time in the app.
      </Text>
      {error ? <Banner tone="danger" body={error} /> : null}
      <Card>
        <Text variant="subhead" weight="600">
          Day ({tz.replace(/_/g, " ")})
        </Text>
        <ChipBar>
          {days.map((d) => (
            <Chip key={d.iso} label={d.label} selected={chosenDay === d.iso} onPress={() => setDay(d.iso)} />
          ))}
        </ChipBar>
        <Stepper label="Start time" value={time} min={6 * 60} max={21 * 60} step={15} format={formatMinutes} onChange={setTime} />
        <Text variant="subhead" weight="600">
          Length
        </Text>
        <HStack wrap>
          {[15, 30, 45, 60, 90].map((m) => (
            <Chip key={m} label={`${m} min`} selected={duration === m} onPress={() => setDuration(m)} />
          ))}
        </HStack>
      </Card>
      <Card>
        <Text variant="subhead" weight="600">
          Format
        </Text>
        <HStack wrap>
          {FORMATS.map((f) => (
            <Chip key={f.value} label={f.label} selected={format === f.value} onPress={() => setFormat(f.value)} />
          ))}
        </HStack>
        <TextField label={fmt.placeholder} value={location} onChangeText={setLocation} autoCapitalize={format === "video" ? "none" : "sentences"} keyboardType={format === "video" ? "url" : "default"} error={errors.locationOrLink} />
      </Card>
      <Card>
        <Text variant="subhead" weight="600">
          Interviewers
        </Text>
        <HStack wrap>
          {a.interviewers.map((p) => {
            const on = selectedInterviewers.includes(p.id);
            return <Chip key={p.id} label={p.id === me.user.id ? `${p.name} (you)` : p.name} selected={on} onPress={() => setInterviewers(on ? selectedInterviewers.filter((x) => x !== p.id) : [...selectedInterviewers, p.id])} />;
          })}
        </HStack>
        {errors.interviewerIds ? (
          <Text variant="footnote" color="dangerFg">
            {errors.interviewerIds}
          </Text>
        ) : null}
      </Card>
      <Banner tone="neutral" icon={CalendarClock} body="Calendar sync isn't connected: no calendar invite or email is sent. The candidate and interviewers are notified in the app." />
      <VStack gap={space.sm}>
        <Button label="Propose interview" disabled={location.trim().length < 2 || !selectedInterviewers.length} loading={schedule.isPending} onPress={() => schedule.mutate()} />
      </VStack>
    </Screen>
  );
}
