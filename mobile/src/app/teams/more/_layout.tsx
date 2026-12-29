import { Stack } from "expo-router";
import { detailOptions, useSheetOptions, useStackOptions } from "@/lib/navigation";

export default function TeamsMoreStack() {
  const options = useStackOptions();
  const sheet = useSheetOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: "More" }} />
      <Stack.Screen name="workspace-new" options={{ ...sheet, sheetAllowedDetents: [1], title: "New workspace" }} />
      <Stack.Screen name="staffing" options={{ ...detailOptions, title: "Staff needed" }} />
      <Stack.Screen name="clock-area" options={{ ...detailOptions, title: "Clock-in area" }} />
      <Stack.Screen name="clock-method" options={{ ...detailOptions, title: "How staff clock in" }} />
      <Stack.Screen name="staff-info" options={{ ...detailOptions, title: "What staff see" }} />
    </Stack>
  );
}
