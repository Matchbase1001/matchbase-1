import type { LucideIcon } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { haptic } from "@/lib/haptics";
import { Text } from "./text";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/**
 * Press and hold until the ring fills, then `onComplete` runs. Holding (not tapping)
 * stops pocket and accidental clock-ins. Screen readers get a plain activate action.
 */
export function HoldRing({
  label,
  shortLabel,
  icon: Icon,
  onComplete,
  busy,
  disabled,
  size = 112,
  color = "#25CEAF",
  ink = "#04332B",
  holdMs = 750,
}: {
  label: string;
  shortLabel: string;
  icon: LucideIcon;
  onComplete: () => void;
  busy?: boolean;
  disabled?: boolean;
  size?: number;
  color?: string;
  ink?: string;
  holdMs?: number;
}) {
  const stroke = 8;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const [progress] = useState(() => new Animated.Value(0));
  const [pulse] = useState(() => new Animated.Value(0));
  const anim = useRef<Animated.CompositeAnimation | null>(null);
  const [reduce, setReduce] = useState(false);
  const inactive = disabled || busy;

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce);
  }, []);

  // A slow pulse around the button invites the press; off with Reduce Motion or while busy.
  useEffect(() => {
    if (reduce || inactive) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 2200, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [reduce, inactive, pulse]);

  const start = () => {
    if (inactive) return;
    haptic.tap();
    anim.current?.stop();
    anim.current = Animated.timing(progress, { toValue: 1, duration: holdMs, easing: Easing.linear, useNativeDriver: false });
    anim.current.start(({ finished }) => {
      if (!finished) return;
      haptic.success();
      onComplete();
      Animated.timing(progress, { toValue: 0, duration: 400, delay: 300, useNativeDriver: false }).start();
    });
  };
  const cancel = () => {
    anim.current?.stop();
    Animated.timing(progress, { toValue: 0, duration: 220, useNativeDriver: false }).start();
  };

  const dashoffset = progress.interpolate({ inputRange: [0, 1], outputRange: [circ, 0] });
  const inner = size - stroke * 2 - 16;
  const pulseScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.28] });
  const pulseOpacity = pulse.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.45, 0, 0] });

  return (
    <Pressable
      onPressIn={start}
      onPressOut={cancel}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Press and hold until the ring fills"
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      accessibilityActions={[{ name: "activate" }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "activate" && !inactive) onComplete();
      }}
      style={{ width: size, height: size, opacity: disabled ? 0.5 : 1 }}
    >
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.18)" strokeWidth={stroke} fill="none" />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${circ} ${circ}`}
          strokeDashoffset={dashoffset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <View style={[styles.center, { left: (size - inner) / 2, top: (size - inner) / 2, width: inner, height: inner }]}>
        <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: inner / 2, backgroundColor: color, opacity: pulseOpacity, transform: [{ scale: pulseScale }] }]} />
        <View style={[StyleSheet.absoluteFill, styles.button, { borderRadius: inner / 2, backgroundColor: color }]}>
          {busy ? <ActivityIndicator color={ink} /> : <Icon size={22} color={ink} strokeWidth={2.4} />}
          <Text variant="footnote" weight="800" style={{ color: ink }} maxFontSizeMultiplier={1.2}>
            {shortLabel}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

/** A finished ring with a number in the middle (for Teams: how many are clocked in). */
export function ProgressRing({ value, size = 96, label, sublabel, color = "#25CEAF" }: { value: number; size?: number; label: string; sublabel?: string; color?: string }) {
  const stroke = 8;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.18)" strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${circ} ${circ}`}
          strokeDashoffset={circ * (1 - v)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <Text variant="title2" weight="800" style={{ color: "#FFFFFF" }} maxFontSizeMultiplier={1.2}>
        {label}
      </Text>
      {sublabel ? (
        <Text variant="caption" style={{ color: "#BFD3F7" }} maxFontSizeMultiplier={1.2}>
          {sublabel}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { position: "absolute" },
  button: { alignItems: "center", justifyContent: "center", gap: 2 },
});
