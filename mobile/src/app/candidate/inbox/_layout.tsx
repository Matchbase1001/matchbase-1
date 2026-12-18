import { Stack } from "expo-router";
import { useSheetOptions, useStackOptions } from "@/lib/navigation";

export default function InboxStack() {
  const options = useStackOptions();
  const sheet = useSheetOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: "Inbox" }} />
      <Stack.Screen name="clarification/[id]" options={{ ...sheet, title: "Answer question" }} />
    </Stack>
  );
}
