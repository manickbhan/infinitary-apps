import { expect, test } from "@playwright/test";
import { panelSlot } from "@shared/panelArrangement";
import type { PanelMountState } from "@shared/personal/mounts";
import { surfaceWord } from "../../src/core/personal/panelMounts";
import { SMALLEST_WINDOW } from "../../src/shared/smallestWindow";
import { scratchDir } from "../helpers/scratchDirs";
import { askFirstmate } from "./lastTurn";
import { type LaunchedApp, launchApp } from "./launch";
import { expectClearOf, resizeWindow } from "./layout";
import { movePanelTo } from "./panelLayout";
import { seedClockPanels } from "./personalFixtures";
import { promptInput } from "./prompt";
import { latestContext } from "./providerRequest";
import { focusOn, pressKey, pressWindowKey } from "./windowKeys";

const cities = [
  { title: "Tokyo", zone: "Asia/Tokyo" },
  { title: "London", zone: "Europe/London" },
  { title: "Paris", zone: "Europe/Paris" },
  { title: "Sydney", zone: "Australia/Sydney" },
  { title: "New York", zone: "America/New_York" },
];

/**
 * INFI-37 (part scrolling-rail of INFI-36's approved plan), replacing the
 * INF-609 fold ladder: five genuine personal clock fixtures dock and stay
 * open on a short rail; the rail scrolls instead of folding any of them
 * (tests/e2e/rail-scroll.spec.ts drives wheel and keys at 960x640), a panel
 * the captain expands stays expanded in the saved layout, the rail scrolls
 * on either rail, and a taller window draws every body whole.
 * Data: the existing clock skill fixture with five real cities/time zones.
 * Completion: no panel folded for room and no More row on a scrolling rail;
 * the rail's scrollHeight exceeds its clientHeight and the last panel comes
 * into view; each clock's body is visible at a height that holds them all.
 * Platform: hermetic hidden Electron with resizable content, no external
 * account or native focus. Shared resources: none beyond the default serial
 * desktop lane.
 */
test("crowded rails scroll instead of folding, keep an expand, and draw every body whole when taller", async () => {
  const userDataDir = scratchDir("infinitary-rail-room-");
  seedClockPanels(userDataDir, cities);
  let launched: LaunchedApp = await launchApp({ userDataDir, withMockProvider: true });
  try {
    const { page, app } = launched;
    await expect(page.locator('[data-side-panel^="clock-"]')).toHaveCount(cities.length, {
      timeout: 30_000,
    });
    await page.evaluate(() =>
      window.infinitary.settings.setLayout({
        collapsedPanels: {},
        hiddenPanels: { activity: true, now: true },
        placements: {},
      }),
    );
    // The five-panel rule needs a window below the desktop's normal minimum.
    // Only this disposable window changes its minimum; production is untouched.
    await app.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) win.setMinimumSize(0, 0);
    });
    // 500 px: five panels' floors need more than the rail has, so it scrolls.
    await resizeWindow(app, page, { width: 1280, height: 500 });
    const rail = page.locator('[data-rail="left"]');
    await expect(rail).toHaveAttribute("data-rail-scrolls", "");
    await expect(rail.locator("[data-rail-more]")).toHaveCount(0);
    for (const index of cities.keys())
      await expect(
        page.locator(
          `[data-rail="left"] [data-side-panel="clock-${index}"] [data-side-panel-body]`,
        ),
      ).toBeAttached();
    await expect(page.locator('[data-rail="left"] [data-side-panel-folded]')).toHaveCount(0);
    const metrics = () =>
      rail.evaluate((node) => ({
        scrollHeight: node.scrollHeight,
        clientHeight: node.clientHeight,
        scrollTop: node.scrollTop,
      }));
    const overflows = await metrics();
    expect(overflows.scrollHeight).toBeGreaterThan(overflows.clientHeight);
    // Wheel over the rail's drawn panels (the rail keeps pointer-events: none
    // and its panels take the pointer, chaining the wheel to the scroller).
    const first = await page.locator('[data-side-panel="clock-0"]').boundingBox();
    if (!first) throw new Error("clock-0 has no box");
    await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
    await page.mouse.wheel(0, 600);
    await expect.poll(async () => (await metrics()).scrollTop).toBeGreaterThan(0);
    // Scrolling to the end shows the last panel's body whole in the rail.
    await rail.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    await expect(page.locator('[data-side-panel="clock-4"] [data-side-panel-body]')).toBeVisible();
    expect((await metrics()).scrollTop).toBeGreaterThan(0);
    // The captain's own collapse and expand stay in the saved layout; the
    // rail scrolls, and no room calculation writes a collapse or hide.
    const sydney = page.locator('[data-side-panel="clock-3"]');
    await sydney.locator("[data-side-panel-body]").scrollIntoViewIfNeeded();
    await pressKey(sydney.getByRole("button", { name: /Collapse/ }), "Enter");
    await expect(sydney).toHaveAttribute("data-side-panel-collapsed", "");
    expect(await page.evaluate(() => window.infinitary.settings.getLayout())).toMatchObject({
      collapsedPanels: { "clock-3": true },
    });
    expect((await metrics()).scrollHeight).toBeGreaterThan((await metrics()).clientHeight);
    await pressKey(sydney.getByRole("button", { name: /Expand/ }), "Enter");
    await expect(sydney.locator("[data-side-panel-body]")).toBeVisible();
    const pinned = await page.evaluate(() => window.infinitary.settings.getLayout());
    expect(pinned.collapsedPanels["clock-3"]).toBe(false);
    // A very short, narrow window where the rail ends above the input and
    // even the headers do not fit there (app/promptFoot.ts): the header-only
    // fallback still folds and gathers.
    await resizeWindow(app, page, { width: SMALLEST_WINDOW.width, height: 320 });
    const more = page.locator('[data-rail="left"] [data-rail-more]');
    await expect(more).toBeVisible();
    const hiddenIds = await page
      .locator('[data-side-panel^="clock-"][hidden]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-side-panel")));
    expect(hiddenIds.length).toBeGreaterThanOrEqual(2);
    await expect(more.getByRole("button")).toContainText(String(hiddenIds.length));
    await focusOn(more.getByRole("button"));
    await pressWindowKey(app, "F6");
    await expect(promptInput(page)).toBeFocused();
    await pressWindowKey(app, "F6", ["shift"]);
    await expect(more.getByRole("button")).toBeFocused();
    await pressKey(more.getByRole("button"), "Enter");
    await pressKey(page.getByRole("menu").getByRole("menuitem").first(), "ArrowDown");
    await expect(page.getByRole("menu").getByRole("menuitem").nth(1)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(more.getByRole("button")).toBeFocused();
    const beforePick = await page.evaluate(() => window.infinitary.settings.getLayout());
    expect(beforePick).toEqual(pinned); // Header-only room never writes personal collapse/hide.
    await pressKey(more.getByRole("button"), "Enter");
    const menu = page.getByRole("menu");
    await expectClearOf(page, menu);
    await expect(menu.getByRole("menuitem")).toHaveCount(hiddenIds.length);
    const chosen = hiddenIds[0];
    if (!chosen) throw new Error("No hidden clock to choose");
    const chosenIndex = Number(chosen.slice("clock-".length));
    const city = cities[chosenIndex];
    if (!city) throw new Error("Unknown fixture clock");
    await pressKey(menu.getByRole("menuitem", { name: city.title, exact: true }), "Enter");
    await expect(page.locator(`[data-side-panel="${chosen}"]`)).toBeVisible();
    // INF-2344, captain: "Yes, to the end of its slot, saved in the layout
    // where you can see it." The pick is saved, and the panel sits at its
    // slot's end at the window's edge.
    const picked = async (on: typeof page) => {
      const layout = await on.evaluate(() => window.infinitary.settings.getLayout());
      const at = layout.arrangement && panelSlot(layout.arrangement, chosen);
      const ids = at && layout.arrangement ? layout.arrangement[at.slot.x][at.slot.y] : [];
      return {
        morePick: layout.morePick,
        atEdge: at?.slot.y === "top" ? ids[0] === chosen : ids[ids.length - 1] === chosen,
      };
    };
    await expect.poll(() => picked(page)).toEqual({ morePick: chosen, atEdge: true });
    await launched.close();
    launched = await launchApp({ userDataDir, withMockProvider: true });
    const restarted = launched.page;
    expect(await picked(restarted)).toEqual({ morePick: chosen, atEdge: true });
    await resizeWindow(launched.app, restarted, { width: 1280, height: 1000 });
    await expect(restarted.locator("[data-rail-more]")).toHaveCount(0);
    for (const index of cities.keys())
      await expect(
        restarted.locator(`[data-side-panel="clock-${index}"] [data-side-panel-body]`),
      ).toBeVisible();
    // Move the same panels to the opposite rail through its real layout owner.
    for (const index of cities.keys())
      await movePanelTo(restarted, `clock-${index}`, {
        x: "right",
        y: index === 4 ? "bottom" : "top",
      });
    await launched.app.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) win.setMinimumSize(0, 0);
    });
    await resizeWindow(launched.app, restarted, { width: 1280, height: 420 });
    await expect(restarted.locator('[data-rail="right"]')).toHaveAttribute("data-rail-scrolls", "");
    await restarted.locator('[data-rail="right"]').evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    await expect(
      restarted.locator('[data-rail="right"] [data-side-panel="clock-4"] [data-side-panel-body]'),
    ).toBeVisible();
    await resizeWindow(launched.app, restarted, { width: 1280, height: 1000 });
    await expect(restarted.locator('[data-rail="right"]')).not.toHaveAttribute(
      "data-rail-scrolls",
      "",
    );
    for (const index of cities.keys())
      await expect(
        restarted.locator(
          `[data-rail="right"] [data-side-panel="clock-${index}"] [data-side-panel-body]`,
        ),
      ).toBeVisible();
  } finally {
    await launched.close();
  }
});

/**
 * INF-711 re-typed for INFI-37: the first mate's surfaces list says which
 * panels a short rail folded to their headers and which it gathered into its
 * More row, read from the window's own measure. On a rail that scrolls for
 * room it names every panel drawn or collapsed and never folded or
 * gathered; on the header-only fallback it still names them.
 * Data: the same five clock fixtures. Completion: the first mate's next turn
 * carries the window's answer for each clock, set against what the rail
 * draws at that moment. Platform: hermetic hidden Electron with resizable
 * content and the mock provider. Shared resources: none beyond the default
 * serial desktop lane.
 */
test("the first mate hears a scrolling rail's panels as drawn, and a header-only rail's folds and More", async () => {
  const userDataDir = scratchDir("infinitary-rail-room-said-");
  seedClockPanels(userDataDir, cities);
  const launched = await launchApp({ userDataDir, withMockProvider: true });
  try {
    const { page, app, mockProvider } = launched;
    if (!mockProvider) throw new Error("The journey needs the mock provider");
    await expect(page.locator('[data-side-panel^="clock-"]')).toHaveCount(cities.length, {
      timeout: 30_000,
    });
    await page.evaluate(() =>
      window.infinitary.settings.setLayout({
        collapsedPanels: { "clock-2": true },
        hiddenPanels: { activity: true, now: true },
        placements: {},
      }),
    );
    // As in the journey above, only this disposable window drops its minimum.
    await app.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) win.setMinimumSize(0, 0);
    });
    // At the smallest window 960x640 the rail shares the input's columns and
    // ends above it (data-rail-lifted); its room still falls short of the
    // panels' floors, so it scrolls and nothing folds.
    await resizeWindow(app, page, { width: SMALLEST_WINDOW.width, height: SMALLEST_WINDOW.height });
    const rail = page.locator('[data-rail="left"]');
    await expect(rail).toHaveAttribute("data-rail-scrolls", "");
    await expect(rail.locator("[data-rail-more]")).toHaveCount(0);
    // What the rail draws now: gathered into More (its chrome hidden), folded
    // to its header, collapsed by the captain, or drawn, read off the rail's
    // own marks.
    const drawnAs = async () =>
      Object.fromEntries(
        await page
          .locator('[data-side-panel^="clock-"]')
          .evaluateAll((nodes) =>
            nodes.map((node) => [
              node.getAttribute("data-side-panel") ?? "",
              (node as HTMLElement).hidden
                ? "gathered"
                : node.hasAttribute("data-side-panel-folded")
                  ? "folded"
                  : node.hasAttribute("data-side-panel-collapsed")
                    ? "collapsed"
                    : "drawn",
            ]),
          ),
      ) as Record<string, PanelMountState>;
    const onRail = await drawnAs();
    expect(Object.values(onRail)).not.toContain("gathered");
    expect(Object.values(onRail)).not.toContain("folded");
    expect(onRail["clock-2"]).toBe("collapsed");
    expect(Object.values(onRail).filter((state) => state === "drawn").length).toBe(4);

    const askAbout = async (question: string) => {
      const before = mockProvider.requestBodies().length;
      await askFirstmate(page, question);
      const context = latestContext(mockProvider.requestBodies()[before] ?? "") as
        | { surfaces?: { panels?: { id: string; state: string }[] } }
        | undefined;
      return Object.fromEntries(
        (context?.surfaces?.panels ?? [])
          .filter((panel) => panel.id.startsWith("clock-"))
          .map((panel) => [panel.id, panel.state]),
      );
    };
    const said = await askAbout("Where are my clocks?");
    // The rail drew the same while the first mate was asked.
    expect(await drawnAs()).toEqual(onRail);
    expect(said).toEqual(
      Object.fromEntries(
        Object.entries(onRail).map(([id, state]) => [
          id,
          surfaceWord({ id, kind: "personal", version: null, state, rail: "left", why: null }),
        ]),
      ),
    );

    // The header-only fallback (docs/renderer.md): at a window whose room
    // above the input cannot hold every header, the rail still folds and
    // gathers, and the first mate still hears it. Open every clock again, so
    // the fallback itself folds the ones left drawn.
    await page.evaluate(() =>
      window.infinitary.settings.setLayout({
        collapsedPanels: {},
        hiddenPanels: {},
        placements: {},
      }),
    );
    await resizeWindow(app, page, { width: SMALLEST_WINDOW.width, height: 320 });
    await expect(rail.locator("[data-rail-more]")).toBeVisible();
    const foldedAs = await drawnAs();
    expect(Object.values(foldedAs)).toContain("gathered");
    expect(Object.values(foldedAs)).toContain("folded");
    const foldedSaid = await askAbout("Where are my clocks now?");
    expect(foldedSaid).toEqual(
      Object.fromEntries(
        Object.entries(foldedAs).map(([id, state]) => [
          id,
          surfaceWord({ id, kind: "personal", version: null, state, rail: "left", why: null }),
        ]),
      ),
    );
  } finally {
    await launched.close();
  }
});
