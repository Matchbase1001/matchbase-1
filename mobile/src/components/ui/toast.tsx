import { CircleCheck, TriangleAlert } from "lucide-react-native";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { haptic } from "@/lib/haptics";
import { radius, space, useTheme } from "@/theme";
import { Text } from "./text";

type ToastKind = "success" | "error";
interface ToastMessage {
  id: number;
  kind: ToastKind;
  message: string;
}

const ToastContext = createContext<(kind: ToastKind, message: string) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const counter = useRef(0);
  const show = useCallback((kind: ToastKind, message: string) => {
    counter.current += 1;
    setToast({ id: counter.current, kind, message });
    if (kind === "success") haptic.success();
    else haptic.error();
    AccessibilityInfo.announceForAccessibility(message);
  }, []);
  const hide = useCallback(() => setToast(null), []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast ? <ToastView key={toast.id} toast={toast} onDone={hide} /> : null}
    </ToastContext.Provider>
  );
}

function ToastView({ toast, onDone }: { toast: ToastMessage; onDone: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [anim] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.sequence([
      Animated.spring(anim, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 6 }),
      Animated.delay(toast.kind === "error" ? 4200 : 2600),
      Animated.timing(anim, { toValue: 0, duration: 220, useNativeDriver: true }),
    ]).start(({ finished }) => finished && onDone());
  }, [anim, onDone, toast.kind]);
  const Icon = toast.kind === "success" ? CircleCheck : TriangleAlert;
  const tint = toast.kind === "success" ? colors.positiveFg : colors.dangerFg;
  return (
    <View pointerEvents="none" style={[styles.host, { top: insets.top + space.sm }]}>
      <Animated.View
        style={[
          styles.toast,
          { backgroundColor: colors.surface, borderColor: colors.border, opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-20, 0] }) }] },
        ]}
      >
        <Icon size={20} color={tint} />
        <Text variant="subhead" weight="500" style={styles.text}>
          {toast.message}
        </Text>
      </Animated.View>
    </View>
  );
}

export function useToast() {
  const show = useContext(ToastContext);
  return { success: (m: string) => show("success", m), error: (m: string) => show("error", m) };
}

const styles = StyleSheet.create({
  host: { position: "absolute", left: space.lg, right: space.lg, alignItems: "center" },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 520,
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
  },
  text: { flexShrink: 1 },
});
