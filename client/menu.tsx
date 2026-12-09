import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Pressable, Text, View } from "react-native";
import { Icon, Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { FILL_STYLE, isPoint, useSkin, type Anchor } from "./kit";

/** The view's root, so a popover can place itself against the sidebar slot it lives in. */
export const RootContext = createContext<RefObject<unknown> | null>(null);

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function measure(ref: RefObject<unknown> | null | undefined): Promise<Box | null> {
  return new Promise((resolve) => {
    const node = ref?.current as { measureInWindow?: (done: (x: number, y: number, w: number, h: number) => void) => void } | null | undefined;
    if (!node || typeof node.measureInWindow !== "function") return resolve(null);
    try {
      node.measureInWindow((x, y, width, height) => resolve({ x, y, width, height }));
    } catch {
      resolve(null);
    }
  });
}

interface Place {
  top?: number;
  bottom?: number;
  right?: number;
  left?: number;
  maxHeight: number;
}

/** A right-click menu: its top-left corner at the pointer, upward in the lower half, kept inside the list. */
export function placeAtPoint(point: { x: number; y: number }, root: Box, width: number): Place {
  const left = Math.min(Math.max(8, point.x - root.x), Math.max(8, root.width - width - 8));
  const y = point.y - root.y;
  if (y > root.height / 2) {
    const bottom = Math.max(4, root.height - y);
    return { bottom, left, maxHeight: Math.max(160, root.height - bottom - 8) };
  }
  const top = Math.max(4, y);
  return { top, left, maxHeight: Math.max(160, root.height - top - 8) };
}

/**
 * A button anchor: below it, with the menu's right edge on the button's right edge (Paseo's "align end"). A
 * pointer anchor (right-click): the menu's top-left corner at the pointer, as a context menu opens. Either flips
 * upward in the lower half of the list and stays inside it.
 */
function usePlace(anchor: Anchor | null | undefined, width: number): Place | null {
  const root = useContext(RootContext);
  const [place, setPlace] = useState<Place | null>(null);
  const pointX = isPoint(anchor) ? anchor.x : null;
  const pointY = isPoint(anchor) ? anchor.y : null;
  useEffect(() => {
    let live = true;
    if (pointX !== null && pointY !== null) {
      void measure(root).then((r) => {
        if (!live) return;
        setPlace(r ? placeAtPoint({ x: pointX, y: pointY }, r, width) : { top: 40, right: 8, maxHeight: 600 });
      });
      return () => {
        live = false;
      };
    }
    const ref = isPoint(anchor) ? null : anchor;
    void Promise.all([measure(ref), measure(root)]).then(([a, r]) => {
      if (!live) return;
      if (!a || !r) return setPlace({ top: 40, right: 8, maxHeight: 600 });
      if (!live || !a || !r) return;
      const right = Math.min(Math.max(8, r.x + r.width - (a.x + a.width)), Math.max(8, r.width - width - 8));
      if (a.y + a.height / 2 > r.y + r.height / 2) {
        // An anchor in the lower half (the selection toast) opens the menu upward.
        const bottom = Math.max(4, r.y + r.height - a.y + 4);
        setPlace({ bottom, right, maxHeight: Math.max(160, r.height - bottom - 8) });
        return;
      }
      const top = Math.max(4, a.y + a.height + 4 - r.y);
      setPlace({ top, right, maxHeight: Math.max(160, r.height - top - 8) });
    });
    return () => {
      live = false;
    };
  }, [anchor, pointX, pointY, root, width]);
  return place;
}

/**
 * Paseo's menu surface. With a pointer it is a popover over the list; by touch it is a sheet
 * with a title. `anchor` is the button that opened it.
 */
interface DomNode {
  contains(other: unknown): boolean;
}

/**
 * What a pointer press does while a menu is open: inside the menu, nothing; anywhere else, close it. A press on
 * the sidebar itself is also swallowed, so dismissing the menu does not open or toggle the row under the pointer,
 * as with a native context menu. Presses elsewhere in Paseo go through.
 */
export function outsidePress(target: unknown, panel: DomNode | null, root: DomNode | null): "ignore" | "close" | "close-swallow" {
  if (panel?.contains(target)) return "ignore";
  return root?.contains(target) ? "close-swallow" : "close";
}

/**
 * Close on any press outside the menu, anywhere in the window (the backdrop only covers the sidebar), and when the
 * window loses focus. Web only; native clients use the sheet.
 */
function useDismissOutside(panel: RefObject<unknown>, onClose: () => void) {
  const root = useContext(RootContext);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const doc = (globalThis as { document?: { addEventListener: Function; removeEventListener: Function } }).document;
    const win = globalThis as { addEventListener?: Function; removeEventListener?: Function };
    if (!doc) return;
    const onDown = (event: { target: unknown; stopPropagation(): void; preventDefault(): void }) => {
      const verdict = outsidePress(event.target, panel.current as DomNode | null, (root?.current as DomNode | undefined) ?? null);
      if (verdict === "ignore") return;
      if (verdict === "close-swallow") {
        event.stopPropagation();
        event.preventDefault();
      }
      close.current();
    };
    const onBlur = () => close.current();
    doc.addEventListener("pointerdown", onDown, true);
    win.addEventListener?.("blur", onBlur);
    return () => {
      doc.removeEventListener("pointerdown", onDown, true);
      win.removeEventListener?.("blur", onBlur);
    };
  }, [panel, root]);
}

export function MenuLayer({
  title,
  width,
  anchor,
  onClose,
  children,
}: {
  title: string;
  width: number;
  anchor?: Anchor | null;
  onClose: () => void;
  children: ReactNode;
}) {
  const skin = useSkin();
  const place = usePlace(anchor, width);
  const panel = useRef<unknown>(null);
  useDismissOutside(panel, onClose);
  const { colors } = skin.theme;
  if (skin.compact) {
    return (
      <Modal title={title} open onOpenChange={(open) => (open ? undefined : onClose())}>
        <Modal.Content contentContainerStyle={{ gap: 0, padding: 8 }}>{children}</Modal.Content>
      </Modal>
    );
  }
  return (
    <View style={[FILL_STYLE, { zIndex: 50 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close menu" onPress={onClose} style={FILL_STYLE} />
      <View
        ref={panel as never}
        accessibilityLabel={title}
        style={{
          position: "absolute",
          top: place?.top,
          bottom: place?.bottom,
          right: place?.right,
          left: place?.left,
          width,
          maxHeight: place?.maxHeight ?? 600,
          // Hidden until placed, so it never flashes at a default spot first.
          opacity: place ? 1 : 0,
          overflow: "hidden",
          paddingVertical: 4,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface1,
          shadowColor: colors.foreground,
          shadowOpacity: 0.06,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: 4 },
          elevation: 4,
        }}
      >
        <ScrollView>{children}</ScrollView>
      </View>
    </View>
  );
}

export function MenuItem({
  label,
  icon,
  value,
  chevron,
  checked,
  destructive,
  disabled,
  tint,
  onPress,
}: {
  label: string;
  icon?: string;
  /** Current value shown muted at the end, as a submenu row does. */
  value?: string;
  chevron?: boolean;
  checked?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  /** Icon color override, as a group's folder takes its group's color. */
  tint?: string;
  onPress: () => void;
}) {
  const skin = useSkin();
  const { colors } = skin.theme;
  const [hovered, setHovered] = useState(false);
  const ink = destructive ? colors.statusDanger : colors.foreground;
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityLabel={label}
      accessibilityState={{ checked: Boolean(checked), disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={{
        minHeight: skin.compact ? 44 : 28,
        marginHorizontal: 4,
        paddingVertical: 4,
        paddingHorizontal: 8,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        borderRadius: 6,
        backgroundColor: hovered ? colors.surface2 : "transparent",
        opacity: disabled ? 0.45 : 1,
      }}
    >
      <View style={{ width: 16, alignItems: "center", justifyContent: "center" }}>
        {icon ? <Icon name={icon} size={skin.compact ? 18 : 14} color={destructive ? colors.statusDanger : tint ?? colors.foregroundMuted} /> : null}
      </View>
      <Text style={{ flexShrink: 1, color: ink, fontSize: skin.size.base, lineHeight: 18 }} numberOfLines={1}>
        {label}
      </Text>
      <View style={{ marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
        {value ? (
          <Text style={{ color: colors.foregroundMuted, fontSize: skin.size.base }} numberOfLines={1}>
            {value}
          </Text>
        ) : null}
        {checked ? <Icon name="Check" size={16} color={colors.foregroundMuted} /> : null}
        {chevron ? <Icon name="ChevronRight" size={14} color={colors.foregroundMuted} /> : null}
      </View>
    </Pressable>
  );
}

export function MenuSeparator() {
  const { colors } = useSkin().theme;
  return <View style={{ height: 1, marginVertical: 4, backgroundColor: colors.border }} />;
}

/** A small label above a run of items, as Paseo's menus title a section. */
export function MenuHeading({ title }: { title: string }) {
  const skin = useSkin();
  return (
    <Text style={[skin.small, { paddingHorizontal: 10, paddingTop: 6, paddingBottom: 2 }]} numberOfLines={1}>
      {title}
    </Text>
  );
}

/** The first row of a drilled-in page: a way back to the page above. */
export function MenuBack({ title, onPress }: { title: string; onPress: () => void }) {
  return <MenuItem label={title} icon="ChevronLeft" onPress={onPress} />;
}
