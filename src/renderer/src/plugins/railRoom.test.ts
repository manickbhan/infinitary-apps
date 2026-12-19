import { describe, expect, it } from "vitest";
import {
  headersOnlyRoom,
  heldByLift,
  neededHeight,
  type RailRoomPanel,
  railRoom,
  railScrolls,
} from "./railRoom";

// INFI-37 (part scrolling-rail of INFI-36's approved plan, "Scroll instead of
// folding"): real readings as Rail.tsx measures them - a 40 px header
// (--rail-header-height), a body capped at the four-row floor plus --space-4
// (124 + 16 = 140), a 12 px gap (--space-3).
const panel = (id: string, overrides: Partial<RailRoomPanel> = {}): RailRoomPanel => ({
  id,
  end: "top",
  header: 40,
  body: 140,
  collapsed: false,
  pinned: false,
  ...overrides,
});

const panels: RailRoomPanel[] = [
  "Computers",
  "Subscriptions",
  "Mac CI",
  "Open changes",
  "Tasks",
].map((id, index) => panel(id, { end: index === 4 ? "bottom" : "top" }));

describe("a rail whose open panels need more height than it has", () => {
  it("scrolls and folds nothing, and stops scrolling when the height returns", () => {
    // 5 x 180 + 4 x 12 = 948 px needed against a 600 px rail.
    expect(neededHeight(panels, 12)).toBe(948);
    expect(railScrolls(panels, 600, 12)).toBe(true);
    const room = railRoom(panels, 600, 12, 40);
    expect(room.folded.size).toBe(0);
    expect(room.hidden.size).toBe(0);
    // Exactly the needed height, or half a pixel short of it, is not over.
    expect(railScrolls(panels, 948, 12)).toBe(false);
    expect(railScrolls(panels, 947.6, 12)).toBe(false);
    expect(railScrolls(panels, 947.4, 12)).toBe(true);
    expect(railScrolls(panels, 1000, 12)).toBe(false);
  });

  it("counts a collapsed panel as its header alone and a short body at its own content height", () => {
    const mixed: RailRoomPanel[] = [
      panel("full"),
      panel("short", { body: 60 }),
      panel("collapsed", { collapsed: true, body: 140 }),
    ];
    // 180 + (40 + 60) + 40 + 2 x 12 = 344 px.
    expect(neededHeight(mixed, 12)).toBe(344);
    // The short body keeps its own height: a rail at 344 px fits all three.
    expect(railScrolls(mixed, 344, 12)).toBe(false);
    // One pixel less than their floors plus gaps and the rail scrolls.
    expect(railScrolls(mixed, 343, 12)).toBe(true);
  });

  it("holds nothing for the lift on a rail that scrolls, since the lift folds nothing there", () => {
    // Rail.tsx compares the room it has with the room down to the window's
    // bottom; a normal rail folds in neither, so the lift holds no panel.
    expect([...heldByLift(railRoom(panels, 300, 12, 40), railRoom(panels, 600, 12, 40))]).toEqual(
      [],
    );
  });
});

// The header-only fallback (docs/renderer.md, "The header-only fallback"): a
// rail with no room above the input for each panel's header keeps its full
// height, folds every panel to its header, and gathers the headers that still
// cannot fit into its More row. It is the only rail that still folds.
describe("a rail with no room above the main message", () => {
  const shown = panels.map((item) => ({ ...item, collapsed: false }));

  it("folds every expanded panel to its header and gathers none where the headers fit", () => {
    const room = headersOnlyRoom(shown, 2_000, 12, 40);
    expect([...room.folded]).toEqual(shown.map((item) => item.id));
    expect(room.hidden.size).toBe(0);
  });

  it("holds every panel it folded for the input, not one that fits down to the window's bottom", () => {
    const alone = headersOnlyRoom(shown, 120, 12, 40);
    expect([...alone.folded]).toEqual(shown.map((item) => item.id));
    expect([...heldByLift(alone, railRoom(shown, 1_000, 12, 40))]).toEqual(
      shown.map((item) => item.id),
    );
    expect([...heldByLift(railRoom(shown, 1_000, 12, 40), railRoom(shown, 1_000, 12, 40))]).toEqual(
      [],
    );
  });

  it("gathers the middle headers into More, highest top panel first, keeping the bottom group", () => {
    // Five headers and four gaps: 5 x 40 + 4 x 12 = 248 px. A 200 px room
    // trades one header for the More row's 40 px header, then hides the next.
    const room = headersOnlyRoom(shown, 200, 12, 40);
    expect([...room.hidden]).toEqual(["Open changes", "Mac CI"]);
    expect(shown.filter((item) => !room.hidden.has(item.id)).map((item) => item.id)).toEqual([
      "Computers",
      "Subscriptions",
      "Tasks",
    ]);
  });

  it("keeps a pinned panel until the unpinned ones have gone, and honors a personal collapse", () => {
    const pinned = shown.map((item) => ({ ...item, pinned: item.id === "Open changes" }));
    expect([...headersOnlyRoom(pinned, 200, 12, 40).hidden]).toEqual(["Mac CI", "Subscriptions"]);
    // A panel the person collapsed stays a header even where it would fold.
    const collapsed = shown.map((item) => ({ ...item, collapsed: true }));
    expect(headersOnlyRoom(collapsed, 2_000, 12, 40).folded.size).toBe(0);
    expect(collapsed.every((item) => item.collapsed)).toBe(true);
  });

  it("gathers every header into More when even one cannot fit", () => {
    expect(headersOnlyRoom(shown, 40, 12, 40).hidden.size).toBe(shown.length);
  });

  it("INF-609 write-move: a More choice returns even when the other panels were expanded explicitly", () => {
    const pinned = shown.map((item) => ({ ...item, pinned: item.id !== "Open changes" }));
    const room = headersOnlyRoom(pinned, 144, 12, 40, "Open changes");
    expect(room.hidden.has("Open changes")).toBe(false);
    expect(room.hidden.size).toBe(3);
  });
});
