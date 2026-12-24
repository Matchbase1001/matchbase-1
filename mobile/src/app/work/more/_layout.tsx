import { Stack } from "expo-router";
import { useStackOptions } from "@/lib/navigation";

export default function WorkMoreStack() {
  const options = useStackOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: "More" }} />
      <Stack.Screen name="availability" options={{ headerLargeTitleEnabled: false, title: "Usual availability" }} />
    </Stack>
  );
}
