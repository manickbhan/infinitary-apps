import { describe, expect, it } from "vitest";
import {
  columnTargets,
  type DropGroup,
  EDGE_SCROLL_MAX,
  EDGE_SCROLL_ZONE,
  edgeScrollStep,
  nearestTarget,
} from "./panelDrag";
import { panelStepOf } from "./panelMoveKeys";

/**
 * Where a held panel can land (INF-2344, captain: "i think we should simply
 * make all panel headers draggable"). The geometry is the right rail of the
 * smallest window as the design tokens draw it: 300 wide at x 660, panels
 * 12 apart, Tasks and Knowledge in its bottom group, two of the captain's
 * clocks in its top group.
 */
const RAIL = { left: 660, top: 44, right: 960, bottom: 600 };
const COLUMN = { area: RAIL, left: 672, width: 276, gap: 12 };
const RIGHT: DropGroup[] = [
  {
    slot: { x: "right", y: "top" },
    items: [
      { id: "tokyo-clock", top: 56, bottom: 120 },
      { id: "paris-clock", top: 132, bottom: 196 },
    ],
    empty: { y: 56 },
  },
  {
    slot: { x: "right", y: "bottom" },
    items: [
      { id: "now", top: 360, bottom: 480 },
      { id: "knowledge", top: 492, bottom: 588 },
    ],
    empty: { y: 588 },
  },
];

describe("columnTargets", () => {
  it("offers above each panel and below each group's last, and marks the two around the held panel as where it is", () => {
    const targets = columnTargets("knowledge", RIGHT, COLUMN);
    expect(targets.map((target) => [target.y, target.move])).toEqual([
      [50, { slot: { x: "right", y: "top" }, above: "tokyo-clock" }],
      [126, { slot: { x: "right", y: "top" }, above: "paris-clock" }],
      [202, { slot: { x: "right", y: "top" }, below: "paris-clock" }],
      [354, { slot: { x: "right", y: "bottom" }, above: "now" }],
      [486, null],
      [594, null],
    ]);
    expect(targets[0]?.line).toEqual({ left: 672, top: 50, width: 276 });
    expect(targets[4]?.line).toBeUndefined();
  });

  it("offers an empty group whole, as its outline when the rail has one", () => {
    const zone = { left: 672, top: 56, right: 948, bottom: 120 };
    const targets = columnTargets(
      "now",
      [{ slot: { x: "left", y: "top" }, items: [], empty: { y: 88, zone } }],
      { ...COLUMN, area: { left: 0, top: 44, right: 300, bottom: 600 } },
    );
    expect(targets).toEqual([
      {
        move: { slot: { x: "left", y: "top" } },
        y: 88,
        area: { left: 0, top: 44, right: 300, bottom: 600 },
        zone,
      },
    ]);
  });
});

describe("nearestTarget", () => {
  const targets = columnTargets("knowledge", RIGHT, COLUMN);

  it("lights the place nearest the pointer in the rail it is over", () => {
    expect(nearestTarget(targets, 800, 140)?.move).toEqual({
      slot: { x: "right", y: "top" },
      above: "paris-clock",
    });
    // Just under Tasks' top edge is nearer the place above it than below it.
    expect(nearestTarget(targets, 800, 380)?.move).toEqual({
      slot: { x: "right", y: "bottom" },
      above: "now",
    });
    // Over the held panel itself, nothing moves.
    expect(nearestTarget(targets, 800, 540)?.move).toBeNull();
  });

  it("lights nothing while the pointer is outside every rail", () => {
    expect(nearestTarget(targets, 400, 140)).toBeUndefined();
  });
});

describe("edgeScrollStep", () => {
  // INFI-37: a panel held near the top or bottom edge of a scrolling rail
  // scrolls it on each frame, so a destination below the fold is reachable.
  it("scrolls not at all away from both edges and down near the bottom edge", () => {
    expect(edgeScrollStep(300, 60, 600)).toBe(0);
    expect(edgeScrollStep(200, 60, 600)).toBe(0);
    // Just inside the bottom zone at its inner edge: the slowest step, 1 px.
    expect(edgeScrollStep(600 - EDGE_SCROLL_ZONE - 1, 60, 600)).toBe(0);
    expect(edgeScrollStep(600 - EDGE_SCROLL_ZONE, 60, 600)).toBe(0);
    expect(edgeScrollStep(600 - EDGE_SCROLL_ZONE + 1, 60, 600)).toBe(1);
    // Deeper into the zone scrolls faster, never past the cap per frame.
    expect(edgeScrollStep(580, 60, 600)).toBeGreaterThan(1);
    expect(edgeScrollStep(600, 60, 600)).toBe(EDGE_SCROLL_MAX);
    expect(edgeScrollStep(620, 60, 600)).toBe(EDGE_SCROLL_MAX);
  });

  it("scrolls up near the top edge, symmetric with the bottom", () => {
    expect(edgeScrollStep(60 + EDGE_SCROLL_ZONE - 1, 60, 600)).toBe(-1);
    expect(edgeScrollStep(80, 60, 600)).toBeLessThan(-1);
    expect(edgeScrollStep(60, 60, 600)).toBe(-EDGE_SCROLL_MAX);
    expect(edgeScrollStep(40, 60, 600)).toBe(-EDGE_SCROLL_MAX);
    // A rail taller than two zones keeps the full zone at each edge.
    expect(edgeScrollStep(60 + EDGE_SCROLL_ZONE, 60, 600)).toBe(0);
  });

  it("takes half a short rail for each zone so the two never overlap", () => {
    // A 60 px scrollport: each zone is 30 px, not the full 48.
    expect(edgeScrollStep(90, 60, 120)).toBe(0);
    expect(edgeScrollStep(89, 60, 120)).toBe(-1);
    expect(edgeScrollStep(91, 60, 120)).toBe(1);
    expect(edgeScrollStep(120, 60, 120)).toBe(EDGE_SCROLL_MAX);
    expect(edgeScrollStep(60, 60, 120)).toBe(-EDGE_SCROLL_MAX);
    // A rail with no height at all cannot scroll.
    expect(edgeScrollStep(60, 60, 60)).toBe(0);
  });
});

describe("panelStepOf", () => {
  // The keyboard rule (docs/keyboard.md): a panel moves from its chevron with ⌥ and an arrow.
  it("reads ⌥ with an arrow as one step, and any other chord as none", () => {
    const press = (
      key: string,
      mods: Partial<Record<"alt" | "ctrl" | "meta" | "shift", boolean>>,
    ) =>
      panelStepOf({
        key,
        altKey: mods.alt ?? false,
        ctrlKey: mods.ctrl ?? false,
        metaKey: mods.meta ?? false,
        shiftKey: mods.shift ?? false,
      });
    expect(press("ArrowUp", { alt: true })).toBe("up");
    expect(press("ArrowDown", { alt: true })).toBe("down");
    expect(press("ArrowLeft", { alt: true })).toBe("left");
    expect(press("ArrowRight", { alt: true })).toBe("right");
    expect(press("ArrowUp", {})).toBeNull();
    expect(press("ArrowUp", { alt: true, meta: true })).toBeNull();
    expect(press("ArrowUp", { alt: true, shift: true })).toBeNull();
    expect(press("Enter", { alt: true })).toBeNull();
  });
});
