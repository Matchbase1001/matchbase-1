import { Stack } from "expo-router";
import { detailOptions, useStackOptions } from "@/lib/navigation";

export default function ApplicationsStack() {
  const options = useStackOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: "Applications" }} />
      <Stack.Screen name="job/[id]" options={{ ...detailOptions, title: "Role" }} />
    </Stack>
  );
}
