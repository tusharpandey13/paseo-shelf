import { createContext, useContext, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Pressable, Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import type { GroupColor, HostIcon } from "../shared/schema";

export type Theme = PluginSidebarViewProps["theme"];

/**
 * Paseo's project-tile palette. These are identity colors, not chrome: a project or a group keeps
 * its hue in every theme, as the tiles in Paseo's own list do. Everything else comes from the theme.
 */
export const IDENTITY: Record<GroupColor, string> = {
  violet: "#7a6aa8",
  sky: "#3d7ea6",
  emerald: "#388068",
  orange: "#a4673a",
  pink: "#b05c80",
  indigo: "#6a70b8",
  teal: "#368080",
  red: "#b06260",
  amber: "#8f7838",
  blue: "#5179b0",
};
const IDENTITY_NAMES = Object.keys(IDENTITY) as GroupColor[];

/** The same hash Paseo uses to pick a project's tile color. */
export function identityName(key: string): GroupColor {
  let hash = 0;
  for (const character of key) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return IDENTITY_NAMES[hash % IDENTITY_NAMES.length];
}

export const HOST_ICON_NAME: Record<HostIcon, string> = {
  generic: "Server",
  laptop: "Laptop",
  desktop: "Monitor",
  server: "Server",
  cloud: "Cloud",
  phone: "Smartphone",
};

/** Paseo themes are dark when their base surface is. */
export function isDarkTheme(theme: Theme): boolean {
  return luminance(theme.colors.surface0) < 0.4;
}

function luminance(hex: string): number {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})/i.exec(hex.trim());
  if (!match) return 1;
  const digits = match[1].length === 3 ? [...match[1]].map((c) => c + c).join("") : match[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export interface Skin {
  theme: Theme;
  compact: boolean;
  /** An iOS or Android client: no hover, so hover-only controls show always. */
  native: boolean;
  dark: boolean;
  /** Paseo's row heights: 36 with a pointer, 44 by touch. */
  rowHeight: number;
  /** Vertical padding that keeps a row at `rowHeight` once its 24px controls are counted. */
  rowPad: number;
  /** Font sizes from the text-size setting. */
  size: { base: number; sm: number };
  text: TextStyle;
  muted: TextStyle;
  small: TextStyle;
  title: TextStyle;
}

/**
 * Paseo's type ramp (`appearance/apply.ts` scaleFontSize): base is the Interface size, every other size scales
 * from the authored 14px base and rounds. Line heights stay fixed, as in Paseo's sidebar.
 */
export function typeRamp(textSize: number): { base: number; sm: number } {
  const r = textSize / 14;
  return { base: Math.round(14 * r), sm: Math.round(12 * r) };
}

export function makeSkin(theme: Theme, compact: boolean, native = false, textSize = 14): Skin {
  const { colors } = theme;
  const size = typeRamp(textSize);
  return {
    theme,
    compact,
    native,
    dark: isDarkTheme(theme),
    rowHeight: compact ? 44 : 36,
    rowPad: compact ? 6 : 8,
    size,
    text: { color: colors.foreground, fontSize: size.base, lineHeight: 20 },
    muted: { color: colors.foregroundMuted, fontSize: size.base, lineHeight: 20 },
    small: { color: colors.foregroundMuted, fontSize: size.sm, lineHeight: 16 },
    title: { color: colors.foregroundMuted, fontSize: size.sm },
  };
}

const SkinContext = createContext<Skin | null>(null);

export function SkinProvider({ theme, compact, native = false, textSize, children }: { theme: Theme; compact: boolean; native?: boolean; textSize?: number; children: ReactNode }) {
  const skin = useMemo(() => makeSkin(theme, compact, native, textSize), [theme, compact, native, textSize]);
  return <SkinContext.Provider value={skin}>{children}</SkinContext.Provider>;
}

export function useSkin(): Skin {
  const skin = useContext(SkinContext);
  if (!skin) throw new Error("Shelf skin is missing");
  return skin;
}

/** A faint wash of an identity color, readable on light and dark sidebars. */
export function tint(color: GroupColor, dark: boolean): string {
  return `${IDENTITY[color]}${dark ? "33" : "26"}`;
}

const HoverContext = createContext(false);
export const useHovered = () => useContext(HoverContext);

/** A window position, for a menu opened by right-click. */
export interface Point {
  x: number;
  y: number;
}
/** What a menu is placed against: the button that opened it, or the pointer. */
export type Anchor = RefObject<unknown> | Point;

export function isPoint(anchor: Anchor | null | undefined): anchor is Point {
  return Boolean(anchor) && typeof (anchor as Point).x === "number" && typeof (anchor as Point).y === "number";
}

/** The pointer's window position from a web mouse event, if it has one. */
export function pointOf(event: unknown): Point | undefined {
  const e = event as { nativeEvent?: { clientX?: number; clientY?: number }; clientX?: number; clientY?: number } | undefined;
  const x = e?.nativeEvent?.clientX ?? e?.clientX;
  const y = e?.nativeEvent?.clientY ?? e?.clientY;
  return typeof x === "number" && typeof y === "number" ? { x, y } : undefined;
}

/** Right-click handler: the browser's own menu stays closed, ours opens at the pointer. */
const contextMenu = (open: (point?: Point) => void) => ({
  onContextMenu: (event: { preventDefault?: () => void }) => {
    event.preventDefault?.();
    open(pointOf(event));
  },
});

/**
 * Hover from the browser's pointerenter and pointerleave, which a button inside the row cannot interrupt. The
 * Pressable hover callbacks fire a leave when the pointer moves onto a nested button, so the row lost its wash.
 */
function useRowHover(): [boolean, { onPointerEnter: () => void; onPointerLeave: () => void }] {
  const [hovered, setHovered] = useState(false);
  return [hovered, { onPointerEnter: () => setHovered(true), onPointerLeave: () => setHovered(false) }];
}

const FILL: ViewStyle = { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 };

export interface PressRowProps {
  label: string;
  onPress?: (event: unknown) => void;
  onLongPress?: () => void;
  /** Right-click on the web, with the pointer's position. */
  onSecondary?: (point?: Point) => void;
  selected?: boolean;
  /** Its menu is open: keep the hover wash while the pointer is on the menu. */
  active?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Fill drawn under the hover and selected washes, as a group row's tint. */
  wash?: string;
  radius?: number;
  children: ReactNode;
}

/**
 * A sidebar row: Paseo's hover and selected washes (the foreground color at low opacity, so they
 * work on any sidebar color), a long-press for touch and a right-click for the pointer.
 */
export function PressRow({ label, onPress, onLongPress, onSecondary, selected, active, disabled, style, wash, radius = 8, children }: PressRowProps) {
  const skin = useSkin();
  const [pointerIn, hoverProps] = useRowHover();
  const hovered = pointerIn || Boolean(active);
  const extra = onSecondary ? contextMenu(onSecondary) : {};
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: Boolean(selected), disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      {...hoverProps}
      style={[{ position: "relative", flexDirection: "row", alignItems: "center", borderRadius: radius }, style]}
      {...extra}
    >
      {wash ? <View pointerEvents="none" style={[FILL, { borderRadius: radius, backgroundColor: wash }]} /> : null}
      {selected || hovered ? (
        <View
          pointerEvents="none"
          style={[FILL, { borderRadius: radius, backgroundColor: skin.theme.colors.foreground, opacity: selected ? 0.15 : 0.07 }]}
        />
      ) : null}
      <HoverContext.Provider value={hovered}>{children}</HoverContext.Provider>
    </Pressable>
  );
}

/** A 24px (32 by touch) icon button that shows on row hover, or always by touch. */
export function IconBtn({
  name,
  label,
  onPress,
  size,
  alwaysVisible,
  box,
}: {
  name: string;
  label: string;
  onPress: (anchor: RefObject<unknown>) => void;
  size?: number;
  alwaysVisible?: boolean;
  box?: number;
}) {
  const skin = useSkin();
  const hovered = useHovered();
  const ref = useRef<unknown>(null);
  const side = box ?? (skin.compact ? 32 : 24);
  const visible = alwaysVisible || skin.compact || hovered;
  return (
    <Pressable
      ref={ref as never}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => onPress(ref)}
      style={{ width: side, height: side, borderRadius: 6, alignItems: "center", justifyContent: "center", opacity: visible ? 1 : 0 }}
    >
      <Icon name={name} size={size ?? (skin.compact ? 18 : 14)} color={skin.theme.colors.foregroundMuted} />
    </Pressable>
  );
}

/** Paseo's rule: an `owner/repo` name shows the repo's first letter. */
export function tileLetter(name: string): string {
  const last = name.trim().split("/").filter(Boolean).pop() ?? "";
  return (last.trim()[0] ?? "?").toUpperCase();
}

/** A 16px project tile with its initial. */
export function Tile({ name, colorKey }: { name: string; colorKey: string }) {
  const skin = useSkin();
  return (
    <View style={{ width: 16, height: 16, borderRadius: 4, alignItems: "center", justifyContent: "center", backgroundColor: IDENTITY[identityName(colorKey)] }}>
      <Text style={{ color: skin.theme.colors.accentForeground, fontSize: 9, lineHeight: 16, textAlign: "center" }}>
        {tileLetter(name)}
      </Text>
    </View>
  );
}

/** The 16x20 slot at the start of a row. */
export function Lead({ children }: { children: ReactNode }) {
  return <View style={{ width: 16, height: 20, alignItems: "center", justifyContent: "center" }}>{children}</View>;
}

/** A row's checkbox in selection mode: 15px, radius 2, accent when checked. */
export function Checkbox({ checked }: { checked: boolean }) {
  const { colors } = useSkin().theme;
  return (
    <View
      style={{
        width: 15,
        height: 15,
        borderRadius: 2,
        borderWidth: 1.5,
        borderColor: checked ? colors.accent : colors.border,
        backgroundColor: checked ? colors.accent : "transparent",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {checked ? <Icon name="Check" size={11} color={colors.accentForeground} /> : null}
    </View>
  );
}

/** A badge narrower than this (or than a short name needs) is hidden: the project name has priority. */
export const MIN_BADGE_WIDTH = 40;

/**
 * Server 12 plus the host's name, muted. It gives way before anything else in its row: it shrinks
 * a hundred times faster than a name, the host name truncates before the icon does, and it hides
 * when too little room is left. Rows place it at their far right.
 */
export function HostBadge({ icon, name }: { icon: HostIcon; name: string }) {
  const skin = useSkin();
  const [hidden, setHidden] = useState(false);
  const natural = 15 + name.length * 6;
  return (
    <View
      accessibilityLabel={`Host ${name}`}
      onLayout={(event: { nativeEvent: { layout: { width: number } } }) =>
        setHidden(event.nativeEvent.layout.width < Math.min(MIN_BADGE_WIDTH, natural * 0.9))
      }
      style={{ flexDirection: "row", alignItems: "center", gap: 3, flexShrink: 100, minWidth: 0, opacity: hidden ? 0 : 1 }}
    >
      <View style={{ flexShrink: 0 }}>
        <Icon name={HOST_ICON_NAME[icon]} size={12} color={skin.theme.colors.foregroundMuted} />
      </View>
      <Text style={[skin.small, { flexShrink: 1, minWidth: 0 }]} numberOfLines={1}>
        {name}
      </Text>
    </View>
  );
}

/** Split `owner/repo` so the owner can give way first when the row is narrow. */
export function splitOwnerRepo(name: string): { owner: string; repo: string } | null {
  const slash = name.lastIndexOf("/");
  if (slash <= 0 || slash === name.length - 1) return null;
  return { owner: name.slice(0, slash + 1), repo: name.slice(slash + 1) };
}

/**
 * A project name at 14px. For `owner/repo` the owner shrinks (and ends in an ellipsis) a thousand
 * times faster than the repo, so a long name reads "someow…/project-specs".
 */
export function ProjectName({ name, style }: { name: string; style?: TextStyle }) {
  const skin = useSkin();
  const base = [skin.muted, style];
  const parts = splitOwnerRepo(name);
  if (!parts) {
    return (
      <Text style={[base, { flexShrink: 1 }]} numberOfLines={1}>
        {name}
      </Text>
    );
  }
  return (
    <View style={{ flexDirection: "row", flexShrink: 1, minWidth: 0 }} accessibilityLabel={name}>
      <Text style={[base, { flexShrink: 1000 }]} numberOfLines={1}>
        {parts.owner}
      </Text>
      <Text style={[base, { flexShrink: 1 }]} numberOfLines={1}>
        {parts.repo}
      </Text>
    </View>
  );
}

/** A 36px section header: a 12px muted title, an optional chevron and trailing controls. */
export function SectionHeader({
  title,
  icon,
  onPress,
  collapsed,
  trailing,
  label,
  dim,
  onLongPress,
  onSecondary,
}: {
  title: string;
  icon?: string;
  onPress?: () => void;
  onLongPress?: () => void;
  onSecondary?: (point?: Point) => void;
  collapsed?: boolean;
  trailing?: ReactNode;
  label?: string;
  dim?: boolean;
}) {
  const skin = useSkin();
  const { colors } = skin.theme;
  const [hovered, hoverProps] = useRowHover();
  // As in Paseo's section header: the chevron shows on hover, and always on native or compact layouts.
  const showChevron = hovered || skin.native || skin.compact;
  const body = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, opacity: dim ? 0.6 : 1 }}>
      {icon ? <Icon name={icon} size={12} color={colors.foregroundMuted} /> : null}
      <Text style={skin.title} numberOfLines={1}>
        {title}
      </Text>
      {onPress && showChevron ? <Icon name={collapsed ? "ChevronRight" : "ChevronDown"} size={12} color={colors.foregroundMuted} /> : null}
    </View>
  );
  return (
    <View style={{ minHeight: skin.compact ? 44 : 36, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingLeft: 8, paddingRight: 4 }}>
      {onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label ?? title}
          accessibilityState={{ expanded: !collapsed }}
          onPress={onPress}
          onLongPress={onLongPress}
          {...hoverProps}
          style={{ flexShrink: 1 }}
          {...(onSecondary ? contextMenu(onSecondary) : {})}
        >
          {body}
        </Pressable>
      ) : (
        body
      )}
      {trailing ? <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>{trailing}</View> : null}
    </View>
  );
}

/** A secondary pill button, as in Paseo's selection toast: 28 tall, radius full, 12px medium text. */
export function PillButton({ label, onPress, icon, disabled, iconOnly, anchorRef, kind = "secondary" }: { label: string; onPress: () => void; icon?: string; disabled?: boolean; iconOnly?: boolean; /** Lets a menu opened by this button place itself next to it. */ anchorRef?: RefObject<unknown>; kind?: "secondary" | "primary" | "danger" }) {
  const skin = useSkin();
  const { colors } = skin.theme;
  const fill = kind === "primary" ? colors.accent : kind === "danger" ? colors.statusDanger : colors.border;
  const ink = kind === "secondary" ? colors.foreground : colors.accentForeground;
  return (
    <Pressable
      ref={anchorRef as never}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={{
        height: skin.compact ? 36 : 28,
        minWidth: iconOnly ? (skin.compact ? 36 : 28) : undefined,
        paddingHorizontal: iconOnly ? 0 : 12,
        borderRadius: 999,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        backgroundColor: fill,
        opacity: disabled ? 0.45 : 1,
      }}
    >
      {icon ? <Icon name={icon} size={14} color={ink} /> : null}
      {iconOnly ? null : <Text style={{ color: ink, fontSize: skin.size.sm, fontWeight: "500" }}>{label}</Text>}
    </Pressable>
  );
}

export function Banner({ text, actions }: { text: string; actions?: { label: string; onPress: () => void }[] }) {
  const skin = useSkin();
  const { colors } = skin.theme;
  return (
    <View style={{ marginHorizontal: 8, marginVertical: 4, padding: 8, gap: 6, borderRadius: 8, borderWidth: 1, borderColor: colors.statusWarning, backgroundColor: colors.surface1 }}>
      <Text style={skin.small}>{text}</Text>
      {actions?.length ? (
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
          {actions.map((action) => (
            <PillButton key={action.label} label={action.label} onPress={action.onPress} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** A Paseo-style dialog for the few things that need a form: a name, a confirmation, pasted text. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Modal title={title} open onOpenChange={(open) => (open ? undefined : onClose())}>
      <Modal.Content>
        <View style={{ gap: 8 }}>{children}</View>
      </Modal.Content>
    </Modal>
  );
}

export const FILL_STYLE = FILL;
