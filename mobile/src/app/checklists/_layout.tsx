import { Stack } from "expo-router";
import { useStackOptions } from "@/lib/navigation";

export default function ChecklistsStack() {
  const options = useStackOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: "Checklists" }} />
    </Stack>
  );
}
