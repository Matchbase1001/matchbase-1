import { Stack } from "expo-router";
import { detailOptions, useSheetOptions, useStackOptions } from "@/lib/navigation";

export default function TeamsScheduleStack() {
  const options = useStackOptions();
  const sheet = useSheetOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: "Schedule" }} />
      <Stack.Screen name="[shiftId]" options={{ ...detailOptions, title: "Shift" }} />
      <Stack.Screen name="new" options={{ ...sheet, sheetAllowedDetents: [1], title: "Add shift" }} />
      <Stack.Screen name="auto" options={{ ...detailOptions, title: "Auto-roster" }} />
      <Stack.Screen name="staffing" options={{ ...detailOptions, title: "Staff needed" }} />
    </Stack>
  );
}
