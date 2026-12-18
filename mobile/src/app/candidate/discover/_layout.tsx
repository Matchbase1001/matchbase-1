import { Stack } from "expo-router";
import { detailOptions, useStackOptions } from "@/lib/navigation";

export default function DiscoverStack() {
  const options = useStackOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: "Discover" }} />
      <Stack.Screen name="job/[id]" options={{ ...detailOptions, title: "Role" }} />
      <Stack.Screen name="apply/[id]" options={{ ...detailOptions, title: "Apply" }} />
      <Stack.Screen name="notifications" options={{ ...detailOptions, title: "Notifications" }} />
    </Stack>
  );
}
