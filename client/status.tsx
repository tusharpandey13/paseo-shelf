import { useEffect, useRef } from "react";
import { Animated, View } from "react-native";
import { isDarkTheme, type Theme } from "./kit";

/**
 * Paseo's status-dot colours, copied from `styles/theme.ts` (lightStatusDotColors and darkStatusDotColors).
 * The plugin theme does not carry them, so Shelf picks the light or dark set from the surface colour.
 */
const LIGHT = { success: "#299f51", danger: "#f12e2f", warning: "#b37824", running: "#268ae0" } as const;
const DARK = { success: "#35c264", danger: "#f7796d", warning: "#db932e", running: "#5caaf6" } as const;

export type StatusBucket = "needs_input" | "failed" | "running" | "attention" | "done";

/** Paseo's `getStatusDotColor`: amber needs input, red failed, blue running, green finished, nothing when done. */
export function statusDotColor(status: StatusBucket | undefined, theme: Theme): string | null {
  const set = isDarkTheme(theme) ? DARK : LIGHT;
  if (status === "needs_input") return set.warning;
  if (status === "failed") return set.danger;
  if (status === "running") return set.running;
  if (status === "attention") return set.success;
  return null;
}

// Paseo's geometry (`utils/status-indicator-geometry.ts`, `components/status-ring/geometry.ts`).
export const FILLED_DOT = 6;
export const ALERT_SIZE = 12;
const RING_STROKE = 1.5;
const RING_GAP = 1.5;
const RING_SIZE = FILLED_DOT + (RING_GAP + RING_STROKE) * 2;
export const RING_FRAME = RING_SIZE + 2;
const PERIOD_MS = 900;
const STEPS = Math.max(1, Math.round(PERIOD_MS / (1000 / 30)));

/** Where a ring sits so it is centred on a badge of `badgeSize` at `offset` (Paseo's `getStatusRingOffset`). */
export const ringOffset = (offset: number, badgeSize: number) => offset - (RING_FRAME - badgeSize) / 2;

/**
 * Paseo's running indicator: a faint track, a quarter arc turning once every 900 ms in 30 fps steps, and a
 * centre dot, on a knockout of the row's background.
 */
export function StatusRing({ theme, backdrop }: { theme: Theme; backdrop?: string }) {
  const color = statusDotColor("running", theme) ?? theme.colors.accent;
  const turn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(turn, { toValue: 1, duration: PERIOD_MS, easing: (t: number) => Math.floor(t * STEPS) / STEPS, useNativeDriver: false }),
    );
    loop.start();
    return () => loop.stop();
  }, [turn]);
  const circle = { width: RING_SIZE, height: RING_SIZE, borderRadius: RING_SIZE / 2, borderWidth: RING_STROKE } as const;
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  return (
    <View
      accessibilityLabel="status running"
      style={{ width: RING_FRAME, height: RING_FRAME, borderRadius: RING_FRAME / 2, alignItems: "center", justifyContent: "center", backgroundColor: backdrop }}
    >
      <View style={{ ...circle, position: "absolute", borderColor: color, opacity: 0.3 }} />
      <Animated.View style={{ position: "absolute", width: RING_SIZE, height: RING_SIZE, transform: [{ rotate }] }}>
        <View style={{ ...circle, borderColor: "transparent", borderTopColor: color, opacity: 0.9 }} />
      </Animated.View>
      <View style={{ width: FILLED_DOT, height: FILLED_DOT, borderRadius: FILLED_DOT / 2, backgroundColor: color }} />
    </View>
  );
}
