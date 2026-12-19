/** Visible direct rail children that occupy space, including the rail's own controls. */
export const RAIL_CONTENTS_SELECTOR =
  "[data-rail] > :is([data-side-panel], [data-create-panel-slot], [data-rail-more]):not([hidden])";

/** Set on a rail whose shown panels need more height than it has: it scrolls (design/styles.css). */
export const RAIL_SCROLLS = "data-rail-scrolls";

/** The physical readings of one shown panel, in display order. */
export type RailRoomPanel = {
  id: string;
  end: "top" | "bottom";
  header: number;
  body: number;
  collapsed: boolean;
  pinned: boolean;
};

/** The panels a rail folds to their headers, and the ones it hides into its More row. */
export type RailRoom = { folded: ReadonlySet<string>; hidden: ReadonlySet<string> };

/** The room a rail's panels need at their own heights, gaps included. */
export function neededHeight(panels: readonly RailRoomPanel[], gap: number): number {
  return (
    panels.reduce((sum, panel) => sum + panel.header + (panel.collapsed ? 0 : panel.body), 0) +
    Math.max(0, panels.length - 1) * gap
  );
}

/** Whether the panels' own floors need more room than `height` gives, so the rail scrolls. */
export function railScrolls(
  panels: readonly RailRoomPanel[],
  height: number,
  gap: number,
): boolean {
  return neededHeight(panels, gap) > height + 0.5;
}

/**
 * The panels folded only for the input, by the lift or the header-only
 * fallback: those of `now` that `unlifted`, the same rail's room down to the
 * window's bottom, would draw open.
 */
export function heldByLift(now: RailRoom, unlifted: RailRoom): ReadonlySet<string> {
  return new Set([...now.folded].filter((id) => !unlifted.folded.has(id)));
}

/** Distance of each panel from its anchored end: 0 is the panel at the end. */
function endDistances(panels: readonly RailRoomPanel[]): Map<string, number> {
  const top = panels.filter((panel) => panel.end === "top");
  const bottom = panels.filter((panel) => panel.end === "bottom");
  return new Map([
    ...top.map((panel, index) => [panel.id, index] as const),
    ...bottom.map((panel, index) => [panel.id, bottom.length - 1 - index] as const),
  ]);
}

/**
 * Fold order for a rail that has no room for its headers: pins last, then
 * the panels nearest the middle first. Stable ties keep the top group first.
 */
function hideOrder(panels: readonly RailRoomPanel[], picked?: string): RailRoomPanel[] {
  const distances = endDistances(panels);
  const candidates = [...panels].sort(
    (a, b) =>
      Number(a.pinned) - Number(b.pinned) ||
      (distances.get(b.id) ?? 0) - (distances.get(a.id) ?? 0),
  );
  // Choosing More promises this header back, even when earlier expands are pinned.
  return picked
    ? [...candidates].sort((a, b) => Number(a.id === picked) - Number(b.id === picked))
    : candidates;
}

/**
 * A rail with no room for its headers above the input (app/promptFoot.ts),
 * drawn in its whole room with every panel folded to its header. Only its
 * headers that still cannot fit are gathered into its More row: a rail that
 * is not the header-only fallback scrolls instead (`railScrolls`).
 */
export function headersOnlyRoom(
  panels: readonly RailRoomPanel[],
  height: number,
  gap: number,
  moreHeight: number,
  picked?: string,
): RailRoom {
  const folded = new Set(panels.filter((panel) => !panel.collapsed).map((panel) => panel.id));
  const hidden = new Set<string>();
  const headers = panels.map((panel) => ({ ...panel, collapsed: true }));
  let required = neededHeight(headers, gap);
  for (const panel of hideOrder(headers, picked)) {
    if (required <= height) break;
    // The first hide trades a header for the More row's header, the rest free theirs and the gap.
    required += hidden.size ? -panel.header - gap : moreHeight - panel.header;
    hidden.add(panel.id);
  }
  return { folded, hidden };
}

/**
 * A normal rail never folds a panel for room any more. Its panels keep their
 * floors and, when they need more than the rail's height, the rail scrolls
 * (`railScrolls`, design/styles.css `[data-rail-scrolls]`); only the
 * header-only fallback and the lift still fold, and they take
 * `headersOnlyRoom`.
 */
export function railRoom(
  _panels: readonly RailRoomPanel[],
  _height: number,
  _gap: number,
  _moreHeight: number,
  _picked?: string,
): RailRoom {
  return { folded: new Set(), hidden: new Set() };
}
