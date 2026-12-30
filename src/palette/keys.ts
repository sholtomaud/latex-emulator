/**
 * Keyboard shortcuts (#218), written as "Mod+Shift+P", or "Mod+K R" for one
 * stroke and then another. Mod is ⌘ on a Mac and Ctrl elsewhere; either is
 * taken anywhere. Pure.
 */
export interface KeyLike {
  key: string;
  /** The physical key, when known: ⌥ changes `key` on a Mac (⌥B is "∫"). */
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  timeStamp: number;
}

export const strokesOf = (shortcut: string): string[] => shortcut.split(' ');

export function matchesStroke(stroke: string, e: KeyLike): boolean {
  const parts = stroke.split('+');
  const key = parts.pop()!;
  const alt = parts.includes('Alt');
  return (
    (e.metaKey || e.ctrlKey) === parts.includes('Mod') &&
    e.altKey === alt &&
    e.shiftKey === parts.includes('Shift') &&
    (e.key.toLowerCase() === key.toLowerCase() ||
      (alt && e.code === `Key${key}`))
  );
}

const MODIFIERS = ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph'];
/** How long the first stroke of two waits for the second, in ms. */
const WAIT = 5000;

export type Press = { run: string } | { pending: true } | null;

/** Follows the keys pressed, and says which command they ask for. */
export class KeySequence {
  private bindings: [id: string, strokes: string[]][];
  private mac: boolean;
  private started: { stroke: string; at: number } | null = null;

  constructor(shortcuts: Record<string, readonly string[]>, mac: boolean) {
    this.bindings = Object.entries(shortcuts).flatMap(([id, keys]) =>
      keys.map((k): [string, string[]] => [id, strokesOf(k)])
    );
    this.mac = mac;
  }

  press(e: KeyLike): Press {
    if (MODIFIERS.includes(e.key)) return null;
    const { started } = this;
    this.started = null;
    if (started && e.timeStamp - started.at < WAIT)
      for (const [id, [one, two]] of this.bindings)
        if (two && one === started.stroke && matchesStroke(two, e))
          return { run: id };
    for (const [id, [one, two]] of this.bindings) {
      if (!matchesStroke(one, e)) continue;
      if (!two) return { run: id };
      // Ctrl+K on a Mac deletes to the end of the line.
      if (this.mac && !e.metaKey) continue;
      this.started = { stroke: one, at: e.timeStamp };
      return { pending: true };
    }
    return null;
  }
}

/** As the platform writes it: ⇧⌘P, or Ctrl+Shift+P. */
export function keyLabel(shortcut: string, mac: boolean): string {
  return strokesOf(shortcut)
    .map((stroke) => {
      const parts = stroke.split('+');
      const key = parts.pop()!;
      if (!mac)
        return [...parts.map((p) => (p === 'Mod' ? 'Ctrl' : p)), key].join('+');
      const signs = [
        parts.includes('Alt') && '⌥',
        parts.includes('Shift') && '⇧',
        parts.includes('Mod') && '⌘',
      ];
      return signs.filter(Boolean).join('') + key;
    })
    .join(' ');
}
