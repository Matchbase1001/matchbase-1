import { Stack } from "expo-router";
import { detailOptions, useStackOptions } from "@/lib/navigation";

export default function ProfileStack() {
  const options = useStackOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: "Profile" }} />
      <Stack.Screen name="edit" options={{ ...detailOptions, title: "Edit profile" }} />
      <Stack.Screen name="privacy" options={{ ...detailOptions, title: "Privacy & consent" }} />
      <Stack.Screen name="notifications" options={{ ...detailOptions, title: "Notifications" }} />
    </Stack>
  );
}
