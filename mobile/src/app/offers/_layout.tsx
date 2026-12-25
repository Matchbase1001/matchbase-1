import { Stack } from "expo-router";
import { useStackOptions } from "@/lib/navigation";
import { t } from "@/lib/i18n";

export default function OffersStack() {
  const options = useStackOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: t("Job offers") }} />
    </Stack>
  );
}
