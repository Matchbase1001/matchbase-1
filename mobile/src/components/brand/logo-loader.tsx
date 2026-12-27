import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, View } from "react-native";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/theme";
import { LogoMark } from "./logo";

/** Full-screen launch state: the logo bobs gently while the first screen is chosen. */
export function LogoLoader({ label }: { label?: string }) {
  const { colors } = useTheme();
  const [bob] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) return;
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(bob, { toValue: 1, duration: 550, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(bob, { toValue: 0, duration: 550, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]),
      );
      loop.start();
    });
    return () => loop?.stop();
  }, [bob]);
  const translateY = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -8] });
  const scale = bob.interpolate({ inputRange: [0, 1], outputRange: [1, 1.05] });
  return (
    <View style={{ flex: 1, backgroundColor: colors.background, alignItems: "center", justifyContent: "center", gap: 14 }} accessible accessibilityRole="progressbar" accessibilityLabel={label ?? "Loading"}>
      <Animated.View style={{ transform: [{ translateY }, { scale }] }}>
        <LogoMark height={56} />
      </Animated.View>
      {label ? (
        <Text variant="footnote" color="muted">
          {label}
        </Text>
      ) : null}
    </View>
  );
}
