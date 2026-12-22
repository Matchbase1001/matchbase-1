import { useId } from "react";
import { View } from "react-native";
import Svg, { Circle, Mask, Path } from "react-native-svg";
import { Text } from "@/components/ui/text";
import { LOGO, useTheme } from "@/theme";

// Same geometry as src/components/brand/logo.tsx and src/app/icon.svg.
const LEFT_FIGURE = "M6 34 15 17 24 31.5";
const RIGHT_FIGURE = "M24 31.5 33 17 42 34";
const STROKE = { fill: "none", strokeWidth: 10, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function LogoMark({ height = 28 }: { height?: number }) {
  const maskId = `mb-overlap-${useId().replace(/:/g, "")}`;
  return (
    <View aria-hidden>
      {/* A little room above and below: the heads sit right at the top edge and were clipped. */}
      <Svg width={(height * 48) / 42} height={height} viewBox="0 -1 48 42">
        <Mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="40">
          <Path d={RIGHT_FIGURE} {...STROKE} stroke="#FFFFFF" />
        </Mask>
        <Circle cx="14.5" cy="6" r="5.2" fill={LOGO.blue} />
        <Circle cx="34" cy="5.9" r="5.6" fill={LOGO.teal} />
        <Path d={LEFT_FIGURE} {...STROKE} stroke={LOGO.blue} />
        <Path d={RIGHT_FIGURE} {...STROKE} stroke={LOGO.teal} />
        <Path d={LEFT_FIGURE} {...STROKE} stroke={LOGO.overlap} mask={`url(#${maskId})`} />
      </Svg>
    </View>
  );
}

/** Lowercase wordmark: "match" in navy (white on dark) + "base" in brand blue. */
export function Wordmark({ size = 22 }: { size?: number }) {
  const { colors } = useTheme();
  return (
    // Line height below ~1.3× clips the tops of t, h and b on iOS.
    <Text style={{ fontSize: size, lineHeight: Math.ceil(size * 1.35), paddingTop: 1, fontWeight: "700", letterSpacing: -0.4 }} maxFontSizeMultiplier={1.3}>
      <Text style={{ fontSize: size, fontWeight: "700", color: colors.wordmarkLead }}>match</Text>
      <Text style={{ fontSize: size, fontWeight: "700", color: colors.wordmarkAccent }}>base</Text>
    </Text>
  );
}

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: size * 0.4 }} accessible accessibilityRole="image" accessibilityLabel="Matchbase">
      <LogoMark height={size * 1.3} />
      <Wordmark size={size} />
    </View>
  );
}
