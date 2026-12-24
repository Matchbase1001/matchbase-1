import { Stack } from "expo-router";
import { detailOptions, useSheetOptions, useStackOptions } from "@/lib/navigation";

export default function JobsStack() {
  const options = useStackOptions();
  const sheet = useSheetOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: "Jobs" }} />
      <Stack.Screen name="new" options={{ ...detailOptions, title: "New job" }} />
      <Stack.Screen name="[jobId]/index" options={{ ...detailOptions, title: "Job" }} />
      <Stack.Screen name="[jobId]/applications" options={{ ...detailOptions, title: "Applications" }} />
      <Stack.Screen name="application/[id]/index" options={{ ...detailOptions, title: "Candidate" }} />
      <Stack.Screen name="application/[id]/criterion" options={{ ...sheet, sheetAllowedDetents: [0.5, 1], title: "Why this result" }} />
      <Stack.Screen name="application/[id]/clarify" options={{ ...sheet, title: "Ask the candidate" }} />
      <Stack.Screen name="application/[id]/stage" options={{ ...sheet, title: "Move stage" }} />
      <Stack.Screen name="application/[id]/schedule" options={{ ...sheet, sheetAllowedDetents: [1], title: "Propose interview" }} />
      <Stack.Screen name="application/[id]/note" options={{ ...sheet, sheetAllowedDetents: [0.5, 1], title: "Add note" }} />
    </Stack>
  );
}
