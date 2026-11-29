/* Overview's zone cards: how many go across at each width, how wide one card gets on its own, that a row they don't fill
   is centred (#187), and that the cards in a row start their readings level whatever their title line holds (#119). */
import { type Frame, type Page, expect, test } from "@playwright/test";
import { PAGE, app, goTo, panelFrame } from "./helpers";

test.describe("overview layout", () => {
  /* Window widths are a desktop matter: the phone project's device emulation pins its own. */
  test.skip(({ isMobile }) => isMobile, "desktop window widths");

  const cards = (frame: Frame) => app(frame).locator(".zone-card");
  const LONG = "A zone with a very long name that runs on well past the width of its card, even a card 700px wide";

  /* What HA has stored, plus empty zones copied from Veg until there are `count`, read back after a restart. Unlinked, as
     these are the grid's rules for cards on their own: a family is joined (linked-overview.spec.ts). */
  async function zones(page: Page, count: number, rename: Record<string, string> = {}, describe: Record<string, string> = {}): Promise<Frame> {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    await expect(cards(frame)).toHaveCount(3);
    await page.evaluate(`(() => {
      fakeHA.knobs.restartMs = 100;
      const next = JSON.parse(fakeHA.disk), veg = next.zones.find((z) => z.id === "veg");
      for (const z of next.zones) delete z.parent;
      for (let i = next.zones.length + 1; i <= ${count}; i++) next.zones.push({ ...veg, id: "zone_" + i, name: "Zone " + i, sensors: [], automations: [] });
      for (const z of next.zones) z.name = ${JSON.stringify(rename)}[z.id] ?? z.name;
      for (const z of next.zones) if (${JSON.stringify(describe)}[z.id]) z.description = ${JSON.stringify(describe)}[z.id];
      fakeHA.disk = JSON.stringify(next);
      fakeHA.restart();
    })()`);
    await expect(cards(frame)).toHaveCount(count);
    await expect(app(frame).locator(".fam")).toHaveCount(0);
    return frame;
  }
  /* How many cards share the first card's row. */
  const firstRow = (frame: Frame) =>
    app(frame).evaluate((el) => {
      const tops = [...el.shadowRoot!.querySelectorAll(".zone-card")].map((c) => Math.round(c.getBoundingClientRect().top));
      return tops.filter((t) => t === tops[0]).length;
    });

  /* Overview's zone cards row by row: each card's name, its distance from the grid's left and right edges and its width,
     with the number of columns and a column's width, as the design mock's suite reads them (#187). */
  type Row = { name: string; l: number; r: number; w: number }[];
  const rows = (frame: Frame) =>
    app(frame).evaluate((el) => {
      const grid = el.shadowRoot!.querySelector(".cards.zones")!, g = grid.getBoundingClientRect();
      const cols = getComputedStyle(grid).gridTemplateColumns.split(" ").length, byTop = new Map<number, { name: string; l: number; r: number; w: number }[]>();
      for (const c of el.shadowRoot!.querySelectorAll(".zone-card")) {
        const b = c.getBoundingClientRect(), t = Math.round(b.top);
        byTop.set(t, [...(byTop.get(t) ?? []), { name: c.querySelector("h2")!.textContent!.trim(), l: Math.round(b.left - g.left), r: Math.round(g.right - b.right), w: Math.round(b.width) }]);
      }
      return { cols, col: Math.round((g.width - 12 * (cols - 1)) / cols), rows: [...byTop.keys()].sort((a, b) => a - b).map((t) => byTop.get(t)!.sort((a, b) => a.l - b.l)) };
    });
  /* A row is full when it runs edge to edge, and centred when the space either side of it is the same. */
  const full = (row: Row) => Math.abs(row[0].l) <= 1 && Math.abs(row[row.length - 1].r) <= 1;
  const centred = (row: Row) => Math.abs(row[0].l - row[row.length - 1].r) <= 1 && row[0].l > 100;

  test("one card across until two get about 600px each, three and four only at 700px each", async ({ page }) => {
    const frame = await zones(page, 5);
    for (const [width, across] of [[700, 1], [1000, 1], [1200, 1], [1280, 2], [1700, 2], [2100, 2], [2300, 3], [2600, 3], [3440, 4]]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => firstRow(frame), { message: `${width}px wide` }).toBe(across);
    }
  });

  test("one across, a card stops at 700px and sits in the middle", async ({ page }) => {
    for (const width of [900, 1200]) {
      await page.setViewportSize({ width, height: 900 });
      const frame = await zones(page, 3);
      const grid = (await app(frame).locator(".cards:has(> .zone-card)").boundingBox())!, card = (await cards(frame).first().boundingBox())!;
      expect(card.width, `${width}px wide`).toBeLessThanOrEqual(700.5);
      expect(card.width, `${width}px wide`).toBeGreaterThan(width === 1200 ? 699 : 650);
      expect(Math.abs(card.x - grid.x - (grid.x + grid.width - card.x - card.width))).toBeLessThanOrEqual(1);
    }
  });

  test("two across from 1280px, every card about 600px or wider, so the step down from 700px one across is small", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const frame = await zones(page, 4);
    await expect.poll(async () => (await rows(frame)).cols).toBe(2);
    const at = await rows(frame);
    for (const c of at.rows.flat()) expect(c.w, c.name).toBeGreaterThanOrEqual(595);
  });

  test("two across, a card alone on its row sits centred at a column's width, and a full row stays edge to edge", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const frame = await zones(page, 3);
    await expect.poll(async () => (await rows(frame)).rows.map((r) => r.length)).toEqual([2, 1]);
    const at = await rows(frame);
    expect(full(at.rows[0]), JSON.stringify(at)).toBe(true);
    expect(centred(at.rows[1]), JSON.stringify(at)).toBe(true);
    expect(Math.abs(at.rows[1][0].w - at.col)).toBeLessThanOrEqual(1);
  });

  test("three across, a full row stays edge to edge and the two cards left over are centred together", async ({ page }) => {
    await page.setViewportSize({ width: 2300, height: 900 });
    const frame = await zones(page, 5);
    await expect.poll(async () => (await rows(frame)).rows.map((r) => r.length)).toEqual([3, 2]);
    const at = await rows(frame);
    expect(full(at.rows[0]), JSON.stringify(at)).toBe(true);
    expect(centred(at.rows[1]), JSON.stringify(at)).toBe(true);
    for (const c of at.rows[1]) expect(Math.abs(c.w - at.col)).toBeLessThanOrEqual(1);
  });

  test("at 1500px a card two across and a lone card are each about 700px, and the heading and banners share the grid's edges", async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 900 });
    const frame = await zones(page, 3);
    await expect.poll(async () => (await rows(frame)).rows.map((r) => r.length)).toEqual([2, 1]);
    const at = await rows(frame);
    for (const c of at.rows.flat()) {
      expect(c.w, c.name).toBeGreaterThanOrEqual(695);
      expect(c.w, c.name).toBeLessThanOrEqual(700);
    }
    expect(centred(at.rows[1]), JSON.stringify(at)).toBe(true);
    for (const width of [1500, 2300]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(async () => (await rows(frame)).cols).toBe(width === 1500 ? 2 : 3);
      const edges = await app(frame).evaluate((el) => {
        const R = (e: Element) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; };
        const wrap = el.shadowRoot!.querySelector(".wrap")!;
        return { grid: R(wrap.querySelector(":scope > .cards.zones")!), others: [...wrap.querySelectorAll(":scope > .pagehead, :scope > .notice")].map(R) };
      });
      expect(edges.grid[1] - edges.grid[0], `${width}px wide`).toBeGreaterThan(1100);
      expect(edges.others.length, `${width}px wide: the heading and a banner`).toBeGreaterThanOrEqual(2);
      for (const o of edges.others) expect(o, `${width}px wide`).toEqual(edges.grid);
    }
  });

  test("on a 390px phone a card fills the width between the page's gutters", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const frame = await zones(page, 3);
    const at = await rows(frame), grid = (await app(frame).locator(".cards.zones").boundingBox())!;
    expect(at.cols).toBe(1);
    expect(grid.width).toBeGreaterThanOrEqual(390 - 34);
    for (const c of at.rows.flat()) expect(Math.abs(c.w - grid.width), c.name).toBeLessThanOrEqual(1);
  });

  test("the sample room: Garden alone is centred above the linked pair, and the pair side by side fills its row", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    await expect(cards(frame)).toHaveCount(3);
    for (const width of [1280, 1500]) {
      await page.setViewportSize({ width, height: 900 });
      /* The rows are centred when the grid's new width is reported, a frame after the resize. */
      await expect.poll(async () => { const at = await rows(frame); return at.rows.length === 2 && centred(at.rows[0]); }, { message: `${width}px wide` }).toBe(true);
      const at = await rows(frame);
      expect(at.rows.map((r) => r.length)).toEqual([1, 2]);
      expect(at.rows[0][0].name, `${width}px wide`).toMatch(/^Garden/);
      expect(centred(at.rows[0]), `${width}px wide: ${JSON.stringify(at)}`).toBe(true);
      expect(Math.abs(at.rows[0][0].w - at.col)).toBeLessThanOrEqual(1);
      expect(full(at.rows[1]), `${width}px wide: ${JSON.stringify(at)}`).toBe(true);
    }
  });

  test("two across, a reading's track is never shorter than 150px", async ({ page }) => {
    const frame = await zones(page, 3);
    for (let width = 1300; width <= 2100; width += 200) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => firstRow(frame), { message: `${width}px wide` }).toBe(2);
      const track = (await cards(frame).first().locator(".mrow .track").first().boundingBox())!;
      expect(track.width, `${width}px wide`).toBeGreaterThanOrEqual(150);
    }
  });

  test("a long name wraps, and its neighbour's readings still start level with its own", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const frame = await zones(page, 3, { veg: LONG });
    const long = cards(frame).filter({ hasText: LONG }), garden = cards(frame).filter({ hasText: "Garden" });
    await expect.poll(() => firstRow(frame)).toBe(2);
    /* Wrapped onto more than one line, not cut off. */
    expect((await long.locator("h2").boundingBox())!.height).toBeGreaterThan(40);
    await expect(long.locator("h2")).toHaveText(LONG);
    await expect.poll(async () => Math.abs((await long.locator(".mrow").first().boundingBox())!.y - (await garden.locator(".mrow").first().boundingBox())!.y)).toBeLessThanOrEqual(1);
  });

  /* The description is left to the zone's own page, for space: a card that showed it would also start its readings lower
     than its neighbour's (#201). */
  test("a zone's card leaves out its description, which its page heading still shows, and the row's readings start level", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const DESC = "Flowering tent by the window";
    const frame = await zones(page, 3, {}, { veg: DESC });
    const veg = cards(frame).filter({ hasText: "Veg" }), garden = cards(frame).filter({ hasText: "Garden" });
    await expect.poll(() => firstRow(frame)).toBe(2);
    await expect(veg).toHaveCount(1);
    await expect(veg).not.toContainText(DESC);
    await expect.poll(async () => Math.abs((await veg.locator(".mrow").first().boundingBox())!.y - (await garden.locator(".mrow").first().boundingBox())!.y)).toBeLessThanOrEqual(1);
    await goTo(frame, "Veg");
    await expect(app(frame).locator(".pagehead")).toContainText(DESC);
  });

  /* Sensor states as HA would hold them, updated just now. The page declares fakeHA with const: reached as an expression. */
  const setStates = (page: Page, states: Record<string, string>) =>
    page.evaluate(`(() => {
      for (const [e, state] of Object.entries(${JSON.stringify(states)}))
        fakeHA.states[e] = { entity_id: e, state, attributes: {}, context: { user_id: null, parent_id: null }, last_updated: new Date(Date.now() - 5000).toISOString() };
      fakeHA.publish();
    })()`);

  test("how a zone's sensors were combined is said on its name's line", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(PAGE);
    await setStates(page, {
      "sensor.environment_board_air_temp": "24", "sensor.environment_board_humidity": "60", "sensor.environment_board_vpd": "1.2", "sensor.environment_board_light": "40000",
      "sensor.two_probe_top_temp": "22", "sensor.two_probe_low_temp": "21", "sensor.two_probe_humidity": "70",
    });
    const frame = await panelFrame(page), dialog = app(frame).getByRole("dialog");
    const row = (name: string) => app(frame).locator(".pickwrap", { has: frame.locator("strong", { hasText: name }) });
    await goTo(frame, "Setup");
    await app(frame).getByRole("button", { name: "Add zone" }).click();
    await app(frame).getByLabel("Zone name").fill("Flower tent");
    await app(frame).getByLabel("Zone name").press("Enter");
    await app(frame).getByRole("button", { name: "Review and apply" }).click();
    await dialog.getByRole("button", { name: "Apply 1 change" }).click();
    await app(frame).getByRole("button", { name: "Device identification", exact: true }).click();
    await row("Environment board").getByRole("button").first().click();
    await row("Two probe board").getByRole("button").first().click();
    await row("Two probe board").getByLabel(/^Top temp,/).check();
    for (let i = 0; i < 3; i++) await app(frame).getByRole("button", { name: /^(Next|Review and apply|Finish)$/ }).click();
    await dialog.getByRole("button", { name: /^Apply \d+ changes$/ }).click();
    await goTo(frame, "Overview");
    const card = cards(frame).filter({ hasText: "Flower tent" }), note = card.locator(".card-head .cardnote");
    await expect(note).toHaveText("Average of 2 sensors");
    const name = (await card.locator("h2").boundingBox())!, said = (await note.boundingBox())!;
    expect(said.y).toBeLessThan(name.y + name.height);
    expect(said.y + said.height).toBeGreaterThan(name.y);
    expect(said.x).toBeGreaterThan(name.x + name.width);
  });
});
