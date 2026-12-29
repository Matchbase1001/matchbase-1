import { Stack } from "expo-router";
import { useStackOptions } from "@/lib/navigation";
import { t } from "@/lib/i18n";

export default function WorkHoursStack() {
  const options = useStackOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: t("Hours") }} />
      <Stack.Screen name="fix" options={{ title: t("Fix my hours"), presentation: "modal" }} />
    </Stack>
  );
}
