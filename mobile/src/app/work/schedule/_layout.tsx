import { Stack } from "expo-router";
import { useStackOptions } from "@/lib/navigation";

export default function WorkScheduleStack() {
  const options = useStackOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: "Schedule" }} />
      <Stack.Screen name="swap/[assignmentId]" options={{ title: "Swap shift" }} />
    </Stack>
  );
}
