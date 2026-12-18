import { useCallback, useState, type ReactNode } from "react";
import { RefreshControl, ScrollView, StyleSheet, View, type ScrollViewProps } from "react-native";
import { haptic } from "@/lib/haptics";
import { space, useTheme } from "@/theme";

/** Pull-to-refresh state for a react-query refetch. Shows the spinner only for user-initiated refreshes. */
export function useRefresh(refetch: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    haptic.impact();
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      setRefreshing(false);
    }
  }, [refetch]);
  return { refreshing, onRefresh };
}

interface ScreenProps extends Omit<ScrollViewProps, "refreshControl"> {
  children: ReactNode;
  /** Enables pull-to-refresh. */
  onRefresh?: () => Promise<unknown>;
  padded?: boolean;
}

/**
 * Scrollable screen body. `contentInsetAdjustmentBehavior="automatic"` lets the native
 * header collapse its large title and keeps content clear of the safe areas and tab bar.
 */
export function Screen({ children, onRefresh, padded = true, contentContainerStyle, ...rest }: ScreenProps) {
  const { colors } = useTheme();
  const refresh = useRefresh(onRefresh ?? (async () => undefined));
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={[padded && styles.padded, contentContainerStyle]}
      refreshControl={onRefresh ? <RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors.muted} /> : undefined}
      {...rest}
    >
      {children}
    </ScrollView>
  );
}

/** Vertical stack with consistent spacing. */
export function VStack({ children, gap = space.lg, style }: { children: ReactNode; gap?: number; style?: ScrollViewProps["style"] }) {
  return <View style={[{ gap }, style]}>{children}</View>;
}

export function HStack({ children, gap = space.sm, wrap, style }: { children: ReactNode; gap?: number; wrap?: boolean; style?: ScrollViewProps["style"] }) {
  return <View style={[{ flexDirection: "row", alignItems: "center", gap, flexWrap: wrap ? "wrap" : "nowrap" }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  padded: { padding: space.lg, paddingBottom: space.xxl * 2, gap: space.lg },
});
