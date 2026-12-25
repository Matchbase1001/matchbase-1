import { useState } from "react";
import { t } from "@/lib/i18n";
import { useMyShifts, usePickupShifts } from "@/api/roster";
import { PickupList, ShiftList, SwapList } from "@/components/work/shift-lists";
import { useMySwaps } from "@/api/swaps";
import { Screen, SegmentedControl, VStack } from "@/components/ui";
import { space } from "@/theme";

type Tab = "mine" | "pickup" | "swaps";

/** Their shifts (accept, decline, can't work) and open shifts to pick up. */
export default function WorkSchedule() {
  const [tab, setTab] = useState<Tab>("mine");
  const shifts = useMyShifts();
  const pickup = usePickupShifts();
  const swaps = useMySwaps();
  return (
    <Screen onRefresh={() => Promise.all([shifts.refetch(), pickup.refetch(), swaps.refetch()])}>
      <VStack gap={space.lg}>
        <SegmentedControl<Tab>
          accessibilityLabel="My shifts or pick up shifts"
          value={tab}
          onChange={setTab}
          segments={[
            { value: "mine", label: t("My shifts") },
            { value: "pickup", label: t("Pick up"), count: pickup.data?.shifts.length || undefined },
            { value: "swaps", label: t("Swaps"), count: swaps.data?.swaps.filter((w) => w.direction === "incoming" && w.status === "requested").length || undefined },
          ]}
        />
        {tab === "mine" ? <ShiftList query={shifts} /> : tab === "pickup" ? <PickupList query={pickup} /> : <SwapList query={swaps} />}
      </VStack>
    </Screen>
  );
}
