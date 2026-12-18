import type { AnswerValue, ApplicationQuestion, WeeklyAvailability } from "@domain/types";
import { formatMinutes, inputToMinutes, minutesToInput, summariseAvailability } from "@domain/time";
import { CalendarClock, FileText } from "lucide-react-native";
import { View } from "react-native";
import { Banner, Chip, HStack, Stepper, Text, TextField, VStack } from "@/components/ui";
import { space } from "@/theme";

interface Props {
  question: ApplicationQuestion;
  value: AnswerValue | undefined;
  onChange: (v: AnswerValue) => void;
  error?: string;
}

/** Native input for each hosted-form question type. Encodings match the web form (src/components/apply/question-fields.tsx). */
export function QuestionField({ question: q, value, onChange, error }: Props) {
  const label = `${q.label}${q.required ? " *" : ""}`;
  const header = (
    <View style={{ gap: 2 }}>
      <Text variant="subhead" weight="600">
        {label}
      </Text>
      {q.help ? (
        <Text variant="footnote" color="muted">
          {q.help}
        </Text>
      ) : null}
    </View>
  );
  const errorText = error ? (
    <Text variant="footnote" color="dangerFg" accessibilityRole="alert">
      {error}
    </Text>
  ) : null;

  switch (q.type) {
    case "short_text":
    case "long_text":
      return (
        <TextField
          label={label}
          help={q.help}
          value={typeof value === "string" ? value : ""}
          onChangeText={onChange}
          multiline={q.type === "long_text"}
          maxLength={q.type === "short_text" ? 300 : 4000}
          error={error}
        />
      );
    case "number":
      return (
        <TextField
          label={label}
          help={q.help}
          value={value === undefined || value === null ? "" : String(value)}
          onChangeText={(t) => onChange(t.trim() === "" ? null : /^\d+(\.\d+)?$/.test(t.trim()) ? Number(t) : t)}
          keyboardType="decimal-pad"
          error={error}
        />
      );
    case "date":
      return (
        <TextField
          label={label}
          help={q.help ?? "Format: YYYY-MM-DD"}
          placeholder="2026-11-01"
          value={typeof value === "string" ? value : ""}
          onChangeText={onChange}
          keyboardType="numbers-and-punctuation"
          autoCapitalize="none"
          error={error}
        />
      );
    case "yes_no":
      return (
        <VStack gap={space.sm}>
          {header}
          <HStack>
            <Chip label="Yes" selected={value === true} onPress={() => onChange(true)} />
            <Chip label="No" selected={value === false} onPress={() => onChange(false)} />
          </HStack>
          {errorText}
        </VStack>
      );
    case "single_choice":
      return (
        <VStack gap={space.sm}>
          {header}
          <HStack wrap>
            {(q.options ?? []).map((o) => (
              <Chip key={o} label={o} selected={value === o} onPress={() => onChange(o)} />
            ))}
          </HStack>
          {errorText}
        </VStack>
      );
    case "multi_choice": {
      const picked = Array.isArray(value) ? (value as string[]) : [];
      return (
        <VStack gap={space.sm}>
          {header}
          <HStack wrap>
            {(q.options ?? []).map((o) => (
              <Chip key={o} label={o} selected={picked.includes(o)} onPress={() => onChange(picked.includes(o) ? picked.filter((x) => x !== o) : [...picked, o])} />
            ))}
          </HStack>
          {errorText}
        </VStack>
      );
    }
    case "time_range": {
      const [s = "", e = ""] = typeof value === "string" ? value.split("-") : [];
      const start = inputToMinutes(s);
      const end = inputToMinutes(e);
      const set = (a: number | null, b: number | null) => onChange(a === null ? "" : `${minutesToInput(a)}-${b === null ? "" : minutesToInput(b)}`);
      return (
        <VStack gap={space.sm}>
          {header}
          {start === null ? (
            <Chip label="Add times" selected={false} onPress={() => set(9 * 60, 17 * 60)} />
          ) : (
            <>
              <Stepper label="From" value={start} min={0} max={23 * 60 + 30} step={30} format={formatMinutes} onChange={(v) => set(v, end !== null && end <= v ? Math.min(v + 60, 1440) : end)} />
              {end !== null ? (
                <Stepper label="Until" value={end} min={start + 30} max={1440} step={30} format={formatMinutes} onChange={(v) => set(start, v)} />
              ) : null}
              <Chip label="Not sure when I'd finish" selected={end === null} onPress={() => set(start, end === null ? Math.min(start + 4 * 60, 1440) : null)} />
            </>
          )}
          {errorText}
        </VStack>
      );
    }
    case "availability_grid": {
      const av = value && typeof value === "object" && !Array.isArray(value) ? (value as WeeklyAvailability) : null;
      return (
        <VStack gap={space.sm}>
          {header}
          <Banner
            tone={av ? "intelligence" : "warning"}
            icon={CalendarClock}
            title={av ? "Using your saved weekly availability" : "No weekly availability saved"}
            body={av ? summariseAvailability(av) : "Set your availability in the Availability tab first, then come back to apply."}
          />
          {errorText}
        </VStack>
      );
    }
    case "file":
      return (
        <VStack gap={space.sm}>
          {header}
          <Banner tone="neutral" icon={FileText} body="File uploads aren't available in the app yet. Your profile is sent instead; you can add documents on the web." />
        </VStack>
      );
  }
}
