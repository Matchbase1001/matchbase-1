import { DarkTheme, DefaultTheme, type NativeStackNavigationOptions, type Theme } from "expo-router";
import { Platform } from "react-native";
import { useTheme } from "@/theme";

/** Native stack header styling shared by every tab: iOS large titles that collapse on scroll. */
export function useStackOptions(): NativeStackNavigationOptions {
  const { colors } = useTheme();
  return {
    headerLargeTitleEnabled: Platform.OS === "ios",
    headerLargeTitleShadowVisible: false,
    headerShadowVisible: false,
    headerStyle: { backgroundColor: colors.background },
    headerLargeStyle: { backgroundColor: colors.background },
    headerTitleStyle: { color: colors.foreground },
    headerLargeTitleStyle: { color: colors.foreground },
    headerTintColor: colors.primary,
    headerBackButtonDisplayMode: "minimal",
    contentStyle: { backgroundColor: colors.background },
  };
}

/** Detail screens use a standard (small) title. */
export const detailOptions: NativeStackNavigationOptions = { headerLargeTitleEnabled: false };

/** Form sheets for focused actions (answer a question, move a stage, schedule). */
export function useSheetOptions(): NativeStackNavigationOptions {
  const { colors } = useTheme();
  return {
    presentation: "formSheet",
    sheetGrabberVisible: true,
    sheetAllowedDetents: [0.75, 1],
    sheetCornerRadius: 20,
    headerLargeTitleEnabled: false,
    headerStyle: { backgroundColor: colors.background },
    headerTitleStyle: { color: colors.foreground },
    headerTintColor: colors.primary,
    contentStyle: { backgroundColor: colors.background },
  };
}

export function useNavigationTheme(): Theme {
  const { colors, scheme } = useTheme();
  const base = scheme === "dark" ? DarkTheme : DefaultTheme;
  return {
    ...base,
    colors: { ...base.colors, primary: colors.primary, background: colors.background, card: colors.surface, text: colors.foreground, border: colors.border, notification: colors.dangerFg },
  };
}
