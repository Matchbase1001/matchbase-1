import type { LucideIcon } from "lucide-react-native";
import type { ComponentProps } from "react";
import type { ColorValue } from "react-native";
import type Tabs from "expo-router/js-tabs";
import { elevation, useTheme } from "@/theme";

type TabOptions = NonNullable<ComponentProps<typeof Tabs>["screenOptions"]>;

export function useTabOptions(): TabOptions {
  const { colors } = useTheme();
  return {
    headerShown: false,
    tabBarActiveTintColor: colors.primary,
    tabBarInactiveTintColor: colors.muted,
    tabBarStyle: { backgroundColor: colors.surface, borderTopWidth: 0, ...elevation(colors, 2) },
    tabBarActiveBackgroundColor: colors.primarySoft,
    tabBarItemStyle: { borderRadius: 16, marginHorizontal: 6 },
    tabBarLabelStyle: { fontWeight: "700" },
    tabBarBadgeStyle: { backgroundColor: colors.dangerFg, color: "#FFFFFF" },
  };
}

export function tabIcon(Icon: LucideIcon) {
  return function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Icon color={typeof color === "string" ? color : undefined} size={size - 2} strokeWidth={2} />;
  };
}
