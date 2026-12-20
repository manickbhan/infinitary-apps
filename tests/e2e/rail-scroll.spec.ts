import { expect, type Page, test } from "@playwright/test";
import { panelSlot } from "@shared/panelArrangement";
import { scratchDir } from "../helpers/scratchDirs";
import { type LaunchedApp, launchApp } from "./launch";
import { resizeWindow, settled } from "./layout";
import { movePanelTo, savedArrangement } from "./panelLayout";
import { seedClockPanels } from "./personalFixtures";
import { promptInput } from "./prompt";
import { expectRailsDrawn } from "./rails";
import { focusOn, pressKey, pressWindowKey } from "./windowKeys";

const cities = [
  { title: "Tokyo", zone: "Asia/Tokyo" },
  { title: "London", zone: "Europe/London" },
  { title: "Paris", zone: "Europe/Paris" },
  { title: "Sydney", zone: "Australia/Sydney" },
  { title: "New York", zone: "America/New_York" },
];

/** The rail's own scrollport metrics: clientHeight/scrollHeight and the visible air-free band. */
function scrollMetrics(page: Page, side: "left" | "right") {
  return page.locator(`[data-rail="${side}"]`).evaluate((rail) => {
    const style = getComputedStyle(rail);
    const box = rail.getBoundingClientRect();
    return {
      scrollHeight: rail.scrollHeight,
      clientHeight: rail.clientHeight,
      scrollTop: rail.scrollTop,
      top: box.top + (Number.parseFloat(style.borderTopWidth) || 0),
      bottom: box.bottom - (Number.parseFloat(style.borderBottomWidth) || 0),
    };
  });
}

/** A panel's body box against the rail's visible scrollport. */
function bodyInRail(page: Page, side: "left" | "right", id: string) {
  return page.evaluate(
    ({ side, id }) => {
      const rail = document.querySelector<HTMLElement>(`[data-rail="${side}"]`);
      const body = document.querySelector<HTMLElement>(
        `[data-side-panel="${id}"] [data-side-panel-body]`,
      );
      if (!rail || !body) return null;
      const style = getComputedStyle(rail);
      const box = rail.getBoundingClientRect();
      return {
        body: body.getBoundingClientRect().toJSON() as DOMRect,
        rail: {
          left: box.left,
          right: box.right,
          top: box.top + (Number.parseFloat(style.borderTopWidth) || 0),
          bottom: box.bottom - (Number.parseFloat(style.borderBottomWidth) || 0),
        },
      };
    },
    { side, id },
  );
}

/** Whether the panel's header currently lies whole inside the rail's visible space. */
function headerInSight(page: Page, id: string): Promise<boolean> {
  return page.evaluate((id) => {
    const header = document.querySelector<HTMLElement>(`[data-side-panel="${id}"] > header`);
    const rail = header?.closest<HTMLElement>("[data-rail]");
    if (!header || !rail) return false;
    const style = getComputedStyle(rail);
    const box = rail.getBoundingClientRect();
    const top = box.top + (Number.parseFloat(style.borderTopWidth) || 0);
    const bottom = box.bottom - (Number.parseFloat(style.borderBottomWidth) || 0);
    const at = header.getBoundingClientRect();
    return at.top >= top - 0.5 && at.bottom <= bottom + 0.5;
  }, id);
}

/**
 * INFI-37 (part scrolling-rail of INFI-36's approved plan, the captain: "Also,
 * if the amount of space for the panes is insufficient on the right panel, we
 * should be able to scroll Up and down"): five expanded clock panels on a rail
 * at the smallest window 960x640 need more height than the rail has. Nothing
 * folds and no More row shows; the rail scrolls by wheel, trackpad, Page
 * Up/Down and focus, and scrolling to its end shows the last panel whole. The
 * same five scroll on the right rail too.
 * Data: the existing clock skill fixture with five real cities/time zones.
 * Completion: the rail's scrollHeight exceeds its clientHeight and carries
 * data-rail-scrolls; no panel is folded for room and no More row shows; a
 * wheel over a drawn panel, Page Down/Page Up on the focused rail, and F6 to
 * the last panel all scroll it; at the end the last panel's body lies inside
 * the rail's visible box; the right rail scrolls the same way.
 * Platform: hermetic hidden Electron with the mock provider and the resizable
 * window at its smallest size; no external account or native focus.
 * Shared resources: none beyond the default serial desktop lane.
 */
test("a rail too short for five open panels scrolls to its last panel by wheel, keys and focus on either rail", async () => {
  const userDataDir = scratchDir("infinitary-rail-scroll-");
  seedClockPanels(userDataDir, cities);
  const launched: LaunchedApp = await launchApp({ userDataDir, withMockProvider: true });
  try {
    const { page, app } = launched;
    await expect(page.locator('[data-side-panel^="clock-"]')).toHaveCount(cities.length, {
      timeout: 30_000,
    });
    // Only the five clocks, all expanded, at the smallest window 960x640.
    await page.evaluate(() =>
      window.infinitary.settings.setLayout({
        collapsedPanels: {},
        hiddenPanels: { activity: true, now: true, automation: true },
        placements: {},
      }),
    );
    await resizeWindow(app, page, { width: 960, height: 640 });
    await expectRailsDrawn(page);
    const left = page.locator('[data-rail="left"]');
    await expect(left).toHaveAttribute("data-rail-scrolls", "");
    await expect(left).toHaveAttribute("tabindex", "0");
    await expect(left.locator("[data-rail-more]")).toHaveCount(0);
    await expect(page.locator('[data-rail="left"] [data-side-panel-folded]')).toHaveCount(0);
    for (const index of cities.keys()) {
      const panel = page.locator(`[data-side-panel="clock-${index}"]`);
      await expect(panel.locator("[data-side-panel-body]")).toBeAttached();
      await expect(panel).not.toHaveAttribute("data-side-panel-collapsed", "");
      await expect(panel).not.toHaveAttribute("hidden", "");
    }

    // The rail's box eases between its modes (`--dur-med`); wait for it to
    // settle before wheeling or pressing keys, so the wheel never lands on a
    // rail that has no overflow yet and the keys see fixed page sizes.
    const start = await settled(page, () => scrollMetrics(page, "left"));
    expect(start.scrollHeight).toBeGreaterThan(start.clientHeight);
    expect(start.scrollTop).toBe(0);

    // Wheel over a drawn panel chains to the rail (the rail keeps
    // pointer-events: none; its panels take the pointer).
    const firstHeader = await page.locator('[data-side-panel="clock-0"] > header').boundingBox();
    if (!firstHeader) throw new Error("clock-0's header is not drawn");
    const wheelAt = {
      x: firstHeader.x + firstHeader.width / 2,
      y: firstHeader.y + firstHeader.height / 2,
    };
    await page.mouse.move(wheelAt.x, wheelAt.y);
    await page.mouse.wheel(0, 120);
    await expect.poll(async () => (await scrollMetrics(page, "left")).scrollTop).toBeGreaterThan(0);

    // Page Down and Page Up on the focused rail scroller scroll it
    // (docs/keyboard.md, "Parts of the window"), and Home/End too. A key's
    // scroll animates, so each place is read once it settles.
    await focusOn(left);
    const leftTop = () => settled(page, async () => (await scrollMetrics(page, "left")).scrollTop);
    const beforeKey = await leftTop();
    await pressKey(left, "PageDown");
    const afterPageDown = await leftTop();
    expect(afterPageDown).toBeGreaterThan(beforeKey);
    await pressKey(left, "PageUp");
    const afterPageUp = await leftTop();
    expect(afterPageUp).toBeLessThan(afterPageDown);
    await pressKey(left, "End");
    const atEnd = await leftTop();
    expect(atEnd).toBeGreaterThan(afterPageUp);
    await pressKey(left, "Home");
    await expect.poll(async () => (await scrollMetrics(page, "left")).scrollTop).toBe(0);

    // Scrolling to the end brings the last panel whole into the rail.
    await left.evaluate((node) => {
      (node as HTMLElement).scrollTop = (node as HTMLElement).scrollHeight;
    });
    const end = await bodyInRail(page, "left", "clock-4");
    if (!end) throw new Error("the last clock has no body in the rail");
    expect(end.body.top).toBeGreaterThanOrEqual(end.rail.top - 0.5);
    expect(end.body.bottom).toBeLessThanOrEqual(end.rail.bottom + 0.5);
    const last = await scrollMetrics(page, "left");
    expect(last.scrollTop + last.clientHeight).toBeGreaterThanOrEqual(last.scrollHeight - 1);

    // F6 lands on each panel on a scrolling rail as on any other; focusing a
    // panel whose header is out of sight scrolls the rail so its header sits
    // within the rail's visible space.
    await left.evaluate((node) => {
      (node as HTMLElement).scrollTop = 0;
    });
    await expect.poll(() => headerInSight(page, "clock-4")).toBe(false);
    await focusOn(promptInput(page));
    let landed = "";
    for (let step = 0; step < 12 && landed !== "clock-4"; step += 1) {
      await pressWindowKey(app, "F6");
      landed = await page.evaluate(() => {
        const focused = document.activeElement;
        const region = focused?.closest("[data-window-region]");
        if (region?.getAttribute("data-window-region") !== "panel") return "";
        return focused?.closest("[data-side-panel]")?.getAttribute("data-side-panel") ?? "";
      });
    }
    expect(landed).toBe("clock-4");
    await expect.poll(() => headerInSight(page, "clock-4")).toBe(true);
    expect(
      await settled(page, async () => (await scrollMetrics(page, "left")).scrollTop),
    ).toBeGreaterThan(0);

    // Both rails: the same five move to the right rail and scroll there.
    for (const index of cities.keys())
      await movePanelTo(page, `clock-${index}`, {
        x: "right",
        y: index === 4 ? "bottom" : "top",
      });
    const right = page.locator('[data-rail="right"]');
    await expect(right).toHaveAttribute("data-rail-scrolls", "");
    await expect(right.locator("[data-rail-more]")).toHaveCount(0);
    await expect(page.locator('[data-rail="right"] [data-side-panel-folded]')).toHaveCount(0);
    // Wait for the right rail's box and bottom air to settle before the wheel.
    const rightStart = await settled(page, () => scrollMetrics(page, "right"));
    expect(rightStart.scrollHeight).toBeGreaterThan(rightStart.clientHeight);
    const firstRight = await page
      .locator('[data-rail="right"] [data-side-panel="clock-0"] > header')
      .boundingBox();
    if (!firstRight) throw new Error("clock-0's header is not drawn on the right rail");
    await page.mouse.move(
      firstRight.x + firstRight.width / 2,
      firstRight.y + firstRight.height / 2,
    );
    await page.mouse.wheel(0, 120);
    await expect
      .poll(async () => (await scrollMetrics(page, "right")).scrollTop)
      .toBeGreaterThan(0);
    await right.evaluate((node) => {
      (node as HTMLElement).scrollTop = (node as HTMLElement).scrollHeight;
    });
    const rightEnd = await bodyInRail(page, "right", "clock-4");
    if (!rightEnd) throw new Error("the last clock has no body on the right rail");
    expect(rightEnd.body.top).toBeGreaterThanOrEqual(rightEnd.rail.top - 0.5);
    expect(rightEnd.body.bottom).toBeLessThanOrEqual(rightEnd.rail.bottom + 0.5);

    // A real header drag near the scrollport edge autoscrolls the rail. The
    // drop line is read again after scrolling, so the panel lands at the
    // scrolled target rather than the position from before the edge move.
    const shortBody = await page
      .locator('[data-side-panel="clock-0"] [data-side-panel-body]')
      .boundingBox();
    const bodyFloor = await page.evaluate(() => {
      const probe = document.createElement("div");
      probe.style.height = "var(--rail-body-min-height)";
      document.body.append(probe);
      const height = probe.getBoundingClientRect().height;
      probe.remove();
      return height;
    });
    if (!shortBody) throw new Error("clock-0 body is not rendered");
    expect(shortBody.height).toBeLessThan(bodyFloor);
    await right.evaluate((node) => {
      (node as HTMLElement).scrollTop = 0;
    });
    const dragHeader = await page.locator('[data-side-panel="clock-0"] > header').boundingBox();
    const dragRail = await right.boundingBox();
    const beforeDrag = await savedArrangement(page);
    if (!dragHeader || !dragRail) throw new Error("clock-0 or its rail has no box");
    const dragX = dragHeader.x + dragHeader.width / 2;
    await page.mouse.move(dragX, dragHeader.y + dragHeader.height / 2);
    await page.mouse.down();
    await page.mouse.move(dragX + 12, dragHeader.y + dragHeader.height / 2);
    await page.mouse.move(dragX, dragRail.y + dragRail.height - 4);
    await expect
      .poll(async () => (await scrollMetrics(page, "right")).scrollTop)
      .toBeGreaterThan(0);
    await expect
      .poll(async () => page.locator("[data-panel-drop-line]").count())
      .toBeGreaterThan(0);
    const dropLine = await page.locator("[data-panel-drop-line]").boundingBox();
    if (!dropLine) throw new Error("the scrolled rail has no drop target line");
    await page.mouse.move(dropLine.x + dropLine.width / 2, dropLine.y + 2);
    await page.mouse.up();
    const arrangement = await savedArrangement(page);
    expect(panelSlot(arrangement, "clock-0")).not.toEqual(panelSlot(beforeDrag, "clock-0"));
  } finally {
    await launched.close();
  }
});
