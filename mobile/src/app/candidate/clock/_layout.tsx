import { Stack } from "expo-router";
import { useStackOptions } from "@/lib/navigation";

export default function ClockStack() {
  const options = useStackOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: "Clock" }} />
    </Stack>
  );
}
