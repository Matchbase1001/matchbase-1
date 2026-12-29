import { usePickupShifts } from "@/api/roster";
import { PickupList } from "@/components/work/shift-lists";
import { Screen, Text, VStack } from "@/components/ui";
import { t } from "@/lib/i18n";
import { space } from "@/theme";

/** Open shifts you're free for. First to pick one up gets it. */
export default function PickupScreen() {
  const pickup = usePickupShifts();
  return (
    <Screen onRefresh={() => pickup.refetch()}>
      <VStack gap={space.lg}>
        <Text color="muted" variant="subhead" style={{ paddingHorizontal: space.xs }}>
          {t("Shifts your team needs covered that fit your availability. First to pick one up gets it.")}
        </Text>
        <PickupList query={pickup} />
      </VStack>
    </Screen>
  );
}
