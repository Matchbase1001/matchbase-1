import { useState } from "react";
import { useMyShifts, usePickupShifts } from "@/api/roster";
import { PickupList, ShiftList } from "@/components/work/shift-lists";
import { Screen, SegmentedControl, VStack } from "@/components/ui";
import { space } from "@/theme";

type Tab = "mine" | "pickup";

/** Their shifts (accept, decline, can't work) and open shifts to pick up. */
export default function WorkSchedule() {
  const [tab, setTab] = useState<Tab>("mine");
  const shifts = useMyShifts();
  const pickup = usePickupShifts();
  return (
    <Screen onRefresh={() => Promise.all([shifts.refetch(), pickup.refetch()])}>
      <VStack gap={space.lg}>
        <SegmentedControl<Tab>
          accessibilityLabel="My shifts or pick up shifts"
          value={tab}
          onChange={setTab}
          segments={[
            { value: "mine", label: "My shifts" },
            { value: "pickup", label: "Pick up", count: pickup.data?.shifts.length || undefined },
          ]}
        />
        {tab === "mine" ? <ShiftList query={shifts} /> : <PickupList query={pickup} />}
      </VStack>
    </Screen>
  );
}
