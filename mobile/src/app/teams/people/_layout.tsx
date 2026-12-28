import { Stack } from "expo-router";
import { detailOptions, useStackOptions } from "@/lib/navigation";

export default function TeamsPeopleStack() {
  const options = useStackOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: "Employees" }} />
      <Stack.Screen name="[id]" options={{ ...detailOptions, title: "Team member" }} />
    </Stack>
  );
}
