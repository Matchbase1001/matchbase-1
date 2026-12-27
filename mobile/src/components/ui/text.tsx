import { Text as RNText, type TextProps as RNTextProps } from "react-native";
import { type, useTheme, type Palette, type TextVariant } from "@/theme";

type ColorKey = "foreground" | "muted" | "primary" | "intelligenceText" | "dangerFg" | "positiveFg" | "warningFg" | "primaryForeground" | "heroMuted" | "mint";

export interface TextProps extends RNTextProps {
  variant?: TextVariant;
  color?: ColorKey;
  weight?: "400" | "500" | "600" | "700" | "800";
  center?: boolean;
}

export function Text({ variant = "body", color = "foreground", weight, center, style, ...rest }: TextProps) {
  const { colors } = useTheme();
  return (
    <RNText
      {...rest}
      style={[type[variant], { color: colors[color as keyof Palette] }, weight ? { fontWeight: weight } : null, center ? { textAlign: "center" } : null, style]}
    />
  );
}
