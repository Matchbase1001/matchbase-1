import { Stack } from "expo-router";
import { useStackOptions } from "@/lib/navigation";
import { t } from "@/lib/i18n";

export default function WorkScheduleStack() {
  const options = useStackOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: t("Schedule") }} />
      <Stack.Screen name="swap/[assignmentId]" options={{ title: t("Swap shift") }} />
    </Stack>
  );
}
