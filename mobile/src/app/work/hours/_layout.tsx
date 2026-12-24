import { Stack } from "expo-router";
import { useStackOptions } from "@/lib/navigation";

export default function WorkHoursStack() {
  const options = useStackOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: "Hours" }} />
    </Stack>
  );
}
