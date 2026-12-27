import { useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, View, type DimensionValue, type ViewStyle } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { radius, space, useTheme } from "@/theme";
import { Card } from "./card";

/** One shared sweep so every placeholder on screen shimmers in step. */
const sweep = new Animated.Value(0);
let users = 0;
let loop: Animated.CompositeAnimation | null = null;
function startSweep() {
  users += 1;
  if (users > 1) return;
  void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
    if (reduce || users === 0 || loop) return;
    sweep.setValue(0);
    loop = Animated.loop(Animated.timing(sweep, { toValue: 1, duration: 1300, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
  });
}
function stopSweep() {
  users = Math.max(0, users - 1);
  if (users === 0) {
    loop?.stop();
    loop = null;
  }
}

const BAND = 140;

/** A placeholder bar with a soft light band sweeping across it. `onDark` for use on the hero panel. */
export function Skeleton({ width = "100%", height = 14, rounded = radius.sm, onDark, style }: { width?: DimensionValue; height?: number; rounded?: number; onDark?: boolean; style?: ViewStyle }) {
  const { colors, scheme } = useTheme();
  const [w, setW] = useState(320);
  useEffect(() => {
    startSweep();
    return stopSweep;
  }, []);
  const base = onDark ? "rgba(255,255,255,0.13)" : scheme === "dark" ? colors.border : "#E6EBF3";
  const shine = onDark ? "rgba(255,255,255,0.22)" : scheme === "dark" ? "rgba(255,255,255,0.07)" : "rgba(255,255,255,0.75)";
  const translateX = sweep.interpolate({ inputRange: [0, 1], outputRange: [-BAND, w + BAND] });
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={[{ width, height, borderRadius: rounded, backgroundColor: base, overflow: "hidden" }, style]}>
      <Animated.View style={[StyleSheet.absoluteFill, { width: BAND, transform: [{ translateX }] }]}>
        <Svg width={BAND} height="100%">
          <Defs>
            <LinearGradient id="mbShine" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor={shine} stopOpacity="0" />
              <Stop offset="0.5" stopColor={shine} stopOpacity="1" />
              <Stop offset="1" stopColor={shine} stopOpacity="0" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width={BAND} height="100%" fill="url(#mbShine)" />
        </Svg>
      </Animated.View>
    </View>
  );
}

/** Wraps a screen-shaped placeholder so screen readers hear one "Loading". */
export function SkeletonScreen({ children }: { children: ReactNode }) {
  return (
    <View style={styles.list} accessible accessibilityLabel="Loading" accessibilityRole="progressbar">
      {children}
    </View>
  );
}

/** Placeholder cards shown while a screen's first load is in flight. */
export function SkeletonList({ rows = 4 }: { rows?: number }) {
  return (
    <SkeletonScreen>
      {Array.from({ length: rows }, (_, i) => (
        <Card key={i}>
          <Skeleton width="60%" height={18} />
          <Skeleton width="85%" />
          <Skeleton width="40%" />
        </Card>
      ))}
    </SkeletonScreen>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.md },
});
