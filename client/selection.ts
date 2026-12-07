/**
 * Project selection, after Paseo's workspace selection mode: a modifier click or a long press
 * starts it, a plain click toggles while it runs, Shift extends a range, Escape ends it.
 */
export interface Selection {
  active: boolean;
  selected: ReadonlySet<string>;
  anchor: string | null;
  /** The selection before the current run of Shift-clicks, so a closer Shift-click shrinks the range. */
  base: ReadonlySet<string> | null;
}

export const NO_SELECTION: Selection = { active: false, selected: new Set(), anchor: null, base: null };

export interface Modifiers {
  shift: boolean;
  /** Command on a Mac, Control elsewhere. */
  mod: boolean;
}

/** Modifier keys of a press. Native presses carry none. */
export function readModifiers(event: unknown): Modifiers {
  const source = (event as { nativeEvent?: object } | null)?.nativeEvent ?? event;
  const keys = (source ?? {}) as { shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean };
  return { shift: Boolean(keys.shiftKey), mod: Boolean(keys.metaKey || keys.ctrlKey) };
}

export function enter(id: string): Selection {
  return { active: true, selected: new Set([id]), anchor: id, base: null };
}

export function toggle(state: Selection, id: string): Selection {
  if (!state.active) return enter(id);
  const selected = new Set(state.selected);
  if (!selected.delete(id)) selected.add(id);
  return { active: true, selected, anchor: id, base: null };
}

/** Select from the anchor to `id` over the rows as they are listed now. */
export function range(state: Selection, id: string, ordered: readonly string[]): Selection {
  if (!state.active) return enter(id);
  const from = state.anchor ? ordered.indexOf(state.anchor) : -1;
  const to = ordered.indexOf(id);
  if (from < 0 || to < 0) {
    const selected = new Set(state.selected);
    selected.add(id);
    return { active: true, selected, anchor: id, base: null };
  }
  const base = state.base ?? state.selected;
  const selected = new Set(base);
  for (let i = Math.min(from, to); i <= Math.max(from, to); i += 1) selected.add(ordered[i]);
  return { active: true, selected, anchor: state.anchor, base };
}

/** Route a press on a row: starts, toggles or extends the selection, or returns null for a normal press. */
export function press(state: Selection, id: string, modifiers: Modifiers, ordered: readonly string[]): Selection | null {
  if (!state.active) return modifiers.shift || modifiers.mod ? enter(id) : null;
  return modifiers.shift ? range(state, id, ordered) : toggle(state, id);
}

/** Forget selected rows that are no longer listed. Ends the mode when none are left. */
export function reconcile(state: Selection, available: ReadonlySet<string>): Selection {
  if (!state.active) return state;
  const selected = new Set([...state.selected].filter((id) => available.has(id)));
  if (selected.size === state.selected.size) return state;
  return selected.size === 0 ? NO_SELECTION : { ...state, selected, base: null };
}
