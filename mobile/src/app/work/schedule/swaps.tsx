import { useMySwaps } from "@/api/swaps";
import { SwapList } from "@/components/work/shift-lists";
import { Screen, VStack } from "@/components/ui";
import { space } from "@/theme";

/** Swap requests you've sent and ones teammates sent you. */
export default function SwapsScreen() {
  const swaps = useMySwaps();
  return (
    <Screen onRefresh={() => swaps.refetch()}>
      <VStack gap={space.lg}>
        <SwapList query={swaps} />
      </VStack>
    </Screen>
  );
}
