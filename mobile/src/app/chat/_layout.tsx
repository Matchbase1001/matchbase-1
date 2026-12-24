import { Stack } from "expo-router";
import { useStackOptions } from "@/lib/navigation";

export default function ChatStack() {
  const options = useStackOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: "Team chat" }} />
      <Stack.Screen name="[id]" options={{ title: "Chat" }} />
      <Stack.Screen name="announce" options={{ title: "New announcement", presentation: "modal" }} />
    </Stack>
  );
}
