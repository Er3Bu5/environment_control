/* The real built host and frame, mounted on a page that plays Home Assistant with the mock's fake HA. */
import { type Frame, type Page, expect, test } from "@playwright/test";
import { PAGE, hostButton, hostDialogOpen, hostDialogText, offQuestion, panelFrame, serviceCalls, askHost, holdsPort } from "./helpers";

test.describe("the automation switch", () => {
  type Answer = { ok: boolean; error?: string; code?: string };
  type Link = { id: string; entity: string; group: string };
  type Stored = { revision: number; zones: { id: string; automations?: Link[] }[]; devices: unknown[]; room?: { alertRepeat?: string } };
  /* The frame's messages, sent raw: the host answers them the same whether the panel's own screen sent them or not. */
  const send = (frame: Frame, type: string, body: Record<string, unknown>) => askHost<Answer>(frame, { type, req: 7000 + Math.floor(Math.random() * 1000), ...body });
  const automation = (frame: Frame, body: Record<string, unknown>) => send(frame, "automation", body);
  const calls = (page: Page) => page.evaluate<{ domain: string; service: string; data: Record<string, unknown> }[]>("fakeHA.calls");
  const stored = (page: Page) => page.evaluate<Stored>("JSON.parse(JSON.stringify(fakeHA.config))");
  const state = (page: Page, entity: string) => page.evaluate<string | undefined>(`(fakeHA.states[${JSON.stringify(entity)}] || {}).state`);
  /* A save of the stored setup with one change made to it, as the panel's own save sends it. */
  const save = (frame: Frame, config: Record<string, unknown>, base: number) => send(frame, "save", { base, config });
  const press = async (page: Page, name: "allow" | "cancel") => {
    const button = await hostButton(page, name);
    await page.mouse.click(button!.x, button!.y);
  };
  const asked = async (page: Page) => { await expect.poll(() => hostDialogOpen(page)).toBe(true); return hostDialogText(page); };
  const allow = async (page: Page) => {
    await asked(page);
    /* The yes is off for a second after the dialog appears, so a stray tap can't land on it. */
    await page.waitForTimeout(1100);
    await press(page, "allow");
    await expect.poll(() => hostDialogOpen(page)).toBe(false);
  };
  /* Garden's first link in the sample room, an alert that's on. */
  const HIGH = "automation.critical_garden_temperature_high_day";
  const PORCH = "automation.porch_light_on";
  const REPEAT = "input_number.alert_repeat_window";

  test("switches a zone's linked automation off and on again, and HA then reports it", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    expect(await automation(frame, { zone: "garden", link: "a1", on: false })).toEqual(expect.objectContaining({ ok: true }));
    expect(await calls(page)).toEqual([expect.objectContaining({ domain: "automation", service: "turn_off", data: { entity_id: HIGH } })]);
    await expect.poll(() => state(page, HIGH)).toBe("off");
    expect((await automation(frame, { zone: "garden", link: "a1", on: true })).ok).toBe(true);
    expect((await calls(page)).map((c) => [c.service, c.data])).toEqual([["turn_off", { entity_id: HIGH }], ["turn_on", { entity_id: HIGH }]]);
    await expect.poll(() => state(page, HIGH)).toBe("on");
  });

  test("ignores an entity or a service named by the frame: the switch goes to the zone's own link", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    expect((await automation(frame, { zone: "garden", link: "a1", on: false, entity_id: PORCH, entity: PORCH, service: "trigger" })).ok).toBe(true);
    expect((await calls(page)).map((c) => [c.domain, c.service, c.data])).toEqual([["automation", "turn_off", { entity_id: HIGH }]]);
    expect(await state(page, PORCH)).toBe("on");
  });

  /* Garden's first failsafe in the sample room, on. */
  const RECOVERY = "automation.failsafe_garden_lights_recovery", RECOVERY_NAME = "Failsafe Garden Lights Recovery";
  const recoveryOff = { zone: "garden", link: "a17", on: false };
  test("switching off a stored failsafe asks a person first, whatever the message says, and is sent once, on a yes", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const kept = automation(frame, { ...recoveryOff, group: "control", entity: PORCH, confirmed: true });
    expect(await asked(page)).toBe(offQuestion(RECOVERY, RECOVERY_NAME));
    /* In the dialog's first second a click on the yes does nothing. */
    await press(page, "allow");
    expect(await hostDialogOpen(page)).toBe(true);
    await press(page, "cancel");
    /* Kept on is an answer, not something that went wrong, so there's no error to show. */
    expect(await kept).toEqual({ v: 1, type: "result", req: expect.any(Number), ok: false, code: "kept" });
    expect(await calls(page)).toEqual([]);
    const off = automation(frame, recoveryOff);
    await allow(page);
    expect((await off).ok).toBe(true);
    expect((await calls(page)).map((c) => [c.domain, c.service, c.data])).toEqual([["automation", "turn_off", { entity_id: RECOVERY }]]);
    await expect.poll(() => state(page, RECOVERY)).toBe("off");
  });

  test("switching a failsafe on, or a control automation either way, doesn't ask", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    for (const [link, on] of [["a17", true], ["a20", false], ["a20", true]]) expect((await automation(frame, { zone: "garden", link, on })).ok).toBe(true);
    expect(await hostDialogOpen(page)).toBe(false);
    expect((await calls(page)).map((c) => [c.service, c.data])).toEqual([["turn_on", { entity_id: RECOVERY }], ["turn_off", { entity_id: "automation.garden_lights_on" }], ["turn_on", { entity_id: "automation.garden_lights_on" }]]);
  });

  /* What's stored, changed as another device would change it, and the panel shown it before the test goes on. */
  const changedElsewhere = async (page: Page, frame: Frame, change: string) => {
    const revision = await page.evaluate<number>(`(() => { fakeHA.knobs.restartMs = 50; const c = JSON.parse(fakeHA.disk); ${change}; c.revision += 1; fakeHA.disk = JSON.stringify(c); fakeHA.restart(); return c.revision; })()`);
    await expect.poll(() => frame.evaluate(() => (document.querySelector("ec-app") as unknown as { stored: { revision: number } }).stored.revision)).toBe(revision);
  };
  test("one linked as a failsafe by one zone and not by another, from before an automation had one zone, asks by either link", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    await changedElsewhere(page, frame, `c.zones.find((z) => z.id === "veg").automations.push({ id: "a99", entity: "${RECOVERY}", group: "control" })`);
    const answer = automation(frame, { zone: "veg", link: "a99", on: false });
    expect(await asked(page)).toBe(offQuestion(RECOVERY, RECOVERY_NAME));
    await page.keyboard.press("Escape");
    expect((await answer).code).toBe("kept");
    expect(await serviceCalls(page)).toBe(0);
  });

  test("a second failsafe can't be asked about while the first question is open", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const first = automation(frame, recoveryOff);
    await asked(page);
    expect(await automation(frame, { zone: "garden", link: "a18", on: false })).toEqual(expect.objectContaining({ ok: false, error: "Home Assistant is already asking you about another change." }));
    expect(await asked(page)).toBe(offQuestion(RECOVERY, RECOVERY_NAME));
    await page.keyboard.press("Escape");
    expect((await first).code).toBe("kept");
    expect(await serviceCalls(page)).toBe(0);
  });

  /* A yes is only for the automation the question named, so the link is looked up again after it. */
  const links = `c.zones.find((z) => z.id === "garden").automations`;
  const MEANWHILE: [string, (page: Page, frame: Frame) => Promise<unknown>, string][] = [
    ["its link is gone", (page, frame) => changedElsewhere(page, frame, `${links}.splice(16, 1)`), "That zone doesn't link that automation."],
    ["its link is to another automation", (page, frame) => changedElsewhere(page, frame, `${links}[16].entity = "${PORCH}"`), "That zone doesn't link that automation."],
    ["the automation is unavailable", (page) => page.evaluate(`fakeHA.offline("${RECOVERY}", true)`), "It's unavailable in Home Assistant."],
  ];
  for (const [what, change, why] of MEANWHILE) {
    test(`a yes switches nothing off when ${what} by then`, async ({ page }) => {
      await page.goto(PAGE);
      const frame = await panelFrame(page);
      const answer = automation(frame, recoveryOff);
      await asked(page);
      await change(page, frame);
      expect(await hostDialogText(page)).toBe(offQuestion(RECOVERY, RECOVERY_NAME));
      await allow(page);
      expect(await answer).toEqual(expect.objectContaining({ ok: false, error: why }));
      expect(await serviceCalls(page)).toBe(0);
    });
  }

  const REFUSED: [string, Record<string, unknown>, string][] = [
    ["a link the zone doesn't have", { zone: "garden", link: "nope", on: false }, "doesn't link that automation"],
    ["another zone's link id", { zone: "nursery", link: "a23", on: false }, "doesn't link that automation"],
    ["a zone the setup doesn't have", { zone: "kitchen", link: "a1", on: false }, "doesn't link that automation"],
    ["no zone at all", { link: "a1", on: false }, "Not an automation"],
    ["on that isn't true or false", { zone: "garden", link: "a1", on: "off" }, "Not an automation"],
    ["a link id that's an entity", { zone: "garden", link: "automation.porch_light_on", on: false }, "Not an automation"],
  ];
  for (const [what, body, why] of REFUSED) {
    test(`refuses ${what}`, async ({ page }) => {
      await page.goto(PAGE);
      const frame = await panelFrame(page);
      const r = await automation(frame, body);
      expect(r.ok).toBe(false);
      expect(r.error).toContain(why);
      expect(await serviceCalls(page)).toBe(0);
    });
  }

  test("refuses an automation that's unavailable, or that HA no longer has", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    await page.evaluate(`fakeHA.offline(${JSON.stringify(HIGH)}, true)`);
    expect((await automation(frame, { zone: "garden", link: "a1", on: false })).error).toContain("unavailable");
    await page.evaluate(`(() => { delete fakeHA.states[${JSON.stringify(HIGH)}]; fakeHA.publish(); })()`);
    expect((await automation(frame, { zone: "garden", link: "a1", on: false })).error).toContain("has no");
    expect(await serviceCalls(page)).toBe(0);
  });

  test("a linked automation's state and when it last ran reach the frame, and an unlinked one's never does", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    type Seen = { keys: string[]; got?: { state: string; attributes: Record<string, unknown> } };
    /* The listener goes in first and is waited for: the page and the frame are driven separately, so a state changed
       straight after asking for it could otherwise arrive before anything is listening. */
    await holdsPort(frame);
    await frame.evaluate((entity) => {
      const seen: Seen = { keys: [] };
      (window as unknown as { seen: Seen }).seen = seen;
      (document.querySelector("ec-app") as unknown as { port: MessagePort }).port.addEventListener("message", (e) => {
        if (e.data?.type !== "states") return;
        seen.keys.push(...Object.keys(e.data.states));
        if (e.data.states[entity]) seen.got = e.data.states[entity];
      });
    }, HIGH);
    await page.evaluate(`fakeHA.setState(${JSON.stringify(PORCH)}, "off", {})`);
    await page.evaluate(`fakeHA.setState(${JSON.stringify(HIGH)}, "off", { last_triggered: "2026-11-17T01:00:00+00:00", id: "1699", mode: "single" })`);
    const read = () => frame.evaluate(() => (window as unknown as { seen: Seen }).seen);
    await expect.poll(async () => !!(await read()).got).toBe(true);
    const { keys, got } = (await read()) as Required<Seen>;
    expect(got.state).toBe("off");
    /* Only allowlisted attributes: the name and when it last ran, never its id or how it runs. */
    expect(got.attributes).toEqual({ friendly_name: "Critical Garden Temperature High Day", last_triggered: "2026-11-17T01:00:00+00:00" });
    expect(keys).not.toContain(PORCH);
  });

  test("linking an automation waits for you in the host's own dialog, which names the real one; Escape saves nothing", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const before = await stored(page);
    const zones = before.zones.map((z) => (z.id === "nursery" ? { ...z, automations: [...(z.automations ?? []), { id: "a99", entity: PORCH, group: "failsafe" }] } : z));
    const answer = save(frame, { zones, devices: before.devices }, before.revision);
    await expect.poll(() => hostDialogOpen(page)).toBe(true);
    const text = await hostDialogText(page);
    expect(text).toContain("automation.porch_light_on");
    expect(text).toContain("Porch Light On.");
    expect(text).toContain("Goes under Failsafes.");
    expect(text).toContain("Can be switched on and off. While it's off, Home Assistant doesn't run it.");
    expect(text).toContain("Linked as a failsafe. Once allowed, the panel can switch it off.");
    expect(text).toContain("For the Nursery zone.");
    expect(text).toContain("Allow 1 automation");
    await page.keyboard.press("Escape");
    expect(await answer).toEqual(expect.objectContaining({ ok: false, error: "Not allowed, so nothing was saved." }));
    expect((await stored(page)).revision).toBe(before.revision);
    expect((await automation(frame, { zone: "nursery", link: "a99", on: false })).error).toContain("doesn't link that automation");
    expect(await serviceCalls(page)).toBe(0);
  });

  test("the dialog says which group a new link goes under, and flags one named a failsafe that isn't going under Failsafes", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const before = await stored(page);
    const linked = "Linked as a failsafe. Once allowed, the panel can switch it off.";
    const named = "Its name says it's a failsafe, but it isn't going under Failsafes. It could then be switched off without a question.";
    const cases: [string, string, string, string, string][] = [
      ["automation.tank_watch", "Tank Watch", "control", "Control", ""],
      ["automation.failsafe_tank", "Tank Watch", "alert_day", "Day alerts", named],
      ["automation.fail_safe_tank", "Tank Watch", "alert_night", "Night alerts", named],
      ["automation.tank_watch", "Fail-Safe Tank", "alert_device", "Device alerts", named],
      ["automation.tank_watch", "Tank fail safe", "control", "Control", named],
      ["automation.failsafe_tank", "Failsafe Tank", "failsafe", "Failsafes", linked],
    ];
    for (const [entity, name, group, goes, flag] of cases) {
      await page.evaluate(`fakeHA.setState(${JSON.stringify(entity)}, "on", { friendly_name: ${JSON.stringify(name)} })`);
      const zones = before.zones.map((z) => (z.id === "nursery" ? { ...z, automations: [...(z.automations ?? []), { id: "a99", entity, group }] } : z));
      const answer = save(frame, { zones, devices: before.devices }, before.revision);
      expect(await asked(page)).toContain(`${name}. Goes under ${goes}. Can be switched on and off.`);
      expect(await hostDialogText(page, "STRONG")).toBe(flag);
      await page.keyboard.press("Escape");
      expect((await answer).ok).toBe(false);
    }
  });

  test("once you allow it, the link is stored and the automation can be switched", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const before = await stored(page);
    const zones = before.zones.map((z) => (z.id === "nursery" ? { ...z, automations: [...(z.automations ?? []), { id: "a99", entity: PORCH, group: "control" }] } : z));
    const answer = save(frame, { zones, devices: before.devices }, before.revision);
    await allow(page);
    expect((await answer).ok).toBe(true);
    expect((await stored(page)).zones.find((z) => z.id === "nursery")?.automations).toContainEqual({ id: "a99", entity: PORCH, group: "control" });
    expect((await automation(frame, { zone: "nursery", link: "a99", on: false })).ok).toBe(true);
    await expect.poll(() => state(page, PORCH)).toBe("off");
  });

  test("changing only the group of one that isn't a failsafe doesn't ask again", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const before = await stored(page);
    const zones = before.zones.map((z) => (z.id === "garden" ? { ...z, automations: (z.automations ?? []).map((a) => (a.id === "a1" ? { ...a, group: "alert_device" } : a)) } : z));
    expect((await save(frame, { zones, devices: before.devices }, before.revision)).ok).toBe(true);
    expect(await hostDialogOpen(page)).toBe(false);
    expect((await stored(page)).revision).toBe(before.revision + 1);
  });

  /* Garden's links in the sample room with some put in another group: a17 to a19 are its failsafes. */
  const regrouped = (s: Stored, groups: Record<string, string>) => s.zones.map((z) => (z.id === "garden" ? { ...z, automations: (z.automations ?? []).map((a) => (groups[a.id] ? { ...a, group: groups[a.id] } : a)) } : z));
  const MOVED = "Once moved, it can be switched off without this question.";
  test("taking a failsafe out of Failsafes asks first, a no leaves it there, and after a yes it switches off on the tap", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const before = await stored(page), zones = regrouped(before, { a17: "control" });
    const kept = save(frame, { zones, devices: before.devices }, before.revision);
    expect(await asked(page)).toBe(`Take this out of Failsafes? For the Garden zone. ${RECOVERY} ${RECOVERY_NAME}. Moves from Failsafes to Control. ${MOVED} Keep it there Take it out`);
    await press(page, "allow");
    expect(await hostDialogOpen(page)).toBe(true);
    await press(page, "cancel");
    expect(await kept).toEqual(expect.objectContaining({ ok: false, error: "Not allowed, so nothing was saved." }));
    expect(await stored(page)).toEqual(before);
    const moved = save(frame, { zones, devices: before.devices }, before.revision);
    await allow(page);
    expect((await moved).ok).toBe(true);
    expect((await automation(frame, recoveryOff)).ok).toBe(true);
    expect(await hostDialogOpen(page)).toBe(false);
    await expect.poll(() => state(page, RECOVERY)).toBe("off");
  });

  test("several taken out at once are one question, and one put in or unlinked isn't in it", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const before = await stored(page);
    const zones = regrouped(before, { a1: "failsafe", a17: "alert_night", a18: "control" }).map((z) => ({ ...z, automations: (z.automations ?? []).filter((a) => z.id !== "garden" || a.id !== "a19") }));
    const answer = save(frame, { zones, devices: before.devices }, before.revision);
    const text = await asked(page);
    expect(text).toMatch(/^Take these out of Failsafes\? For the Garden zone\. .* Keep them there Take them out$/);
    expect(text).toContain("Moves from Failsafes to Night alerts.");
    expect(text).toContain("Moves from Failsafes to Control.");
    expect(text.split(MOVED)).toHaveLength(3);
    await page.keyboard.press("Escape");
    expect((await answer).ok).toBe(false);
    expect(await stored(page)).toEqual(before);
  });

  test("a failsafe is taken out only by a yes, whatever id its link is given", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const before = await stored(page);
    const zones = before.zones.map((z) => (z.id === "garden" ? { ...z, automations: (z.automations ?? []).map((a) => (a.id === "a17" ? { id: "a99", entity: a.entity, group: "control" } : a)) } : z));
    const answer = save(frame, { zones, devices: before.devices }, before.revision);
    expect(await asked(page)).toContain("Take this out of Failsafes?");
    await page.keyboard.press("Escape");
    expect((await answer).ok).toBe(false);
  });

  test("a group the panel doesn't know is refused without asking", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const before = await stored(page);
    expect((await save(frame, { zones: regrouped(before, { a17: "other" }), devices: before.devices }, before.revision)).error).toBe("That puts an automation in a group this panel doesn't know.");
    expect(await hostDialogOpen(page)).toBe(false);
    expect(await stored(page)).toEqual(before);
  });

  /* An automation belongs to one zone. The host still asks, as for any automation new to a zone, and the backend's
     refusal comes back as the answer. */
  const TENT_ON = "automation.tent_lights_on";
  test("linking one that another zone already links is refused, and nothing is stored", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const before = await stored(page);
    expect(before.zones.find((z) => z.id === "veg")?.automations?.some((a) => a.entity === TENT_ON)).toBe(true);
    const zones = before.zones.map((z) => (z.id === "garden" ? { ...z, automations: [...(z.automations ?? []), { id: "a99", entity: TENT_ON, group: "control" }] } : z));
    const answer = save(frame, { zones, devices: before.devices }, before.revision);
    await expect.poll(() => hostDialogOpen(page)).toBe(true);
    const text = await hostDialogText(page);
    expect(text).toContain(TENT_ON);
    expect(text).toContain("For the Garden zone.");
    await allow(page);
    expect(await answer).toEqual(expect.objectContaining({ ok: false, error: "An automation can only be linked to one zone." }));
    expect(await stored(page)).toEqual(before);
    expect((await automation(frame, { zone: "garden", link: "a99", on: false })).error).toContain("doesn't link that automation");
    expect(await serviceCalls(page)).toBe(0);
  });

  test("one automation linked in two zones in one save is refused, and nothing is stored", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const before = await stored(page);
    const add = (group: string) => ({ id: "a99", entity: PORCH, group });
    const zones = before.zones.map((z) => (z.id === "garden" ? { ...z, automations: [...(z.automations ?? []), add("control")] } : z.id === "nursery" ? { ...z, automations: [...(z.automations ?? []), add("failsafe")] } : z));
    const answer = save(frame, { zones, devices: before.devices }, before.revision);
    await allow(page);
    expect(await answer).toEqual(expect.objectContaining({ ok: false, error: "An automation can only be linked to one zone." }));
    expect(await stored(page)).toEqual(before);
    expect(await serviceCalls(page)).toBe(0);
  });

  test("an automation moves zone in two saves: unlinked where it is, then linked, asked about, in the new one", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const before = await stored(page);
    const tent = { id: "a99", entity: TENT_ON, group: "control" };
    const both = before.zones.map((z) => (z.id === "nursery" ? { ...z, automations: [...(z.automations ?? []), tent] } : z));
    const inOne = save(frame, { zones: both, devices: before.devices }, before.revision);
    await allow(page);
    expect((await inOne).error).toBe("An automation can only be linked to one zone.");
    const unlinked = before.zones.map((z) => (z.id === "veg" ? { ...z, automations: (z.automations ?? []).filter((a) => a.entity !== TENT_ON) } : z));
    expect((await save(frame, { zones: unlinked, devices: before.devices }, before.revision)).ok).toBe(true);
    expect(await hostDialogOpen(page)).toBe(false);
    const moved = unlinked.map((z) => (z.id === "nursery" ? { ...z, automations: [...(z.automations ?? []), tent] } : z));
    const answer = save(frame, { zones: moved, devices: before.devices }, before.revision + 1);
    await allow(page);
    expect((await answer).ok).toBe(true);
    const after = await stored(page);
    expect(after.zones.filter((z) => z.automations?.some((a) => a.entity === TENT_ON)).map((z) => z.id)).toEqual(["nursery"]);
    expect((await automation(frame, { zone: "nursery", link: "a99", on: true })).ok).toBe(true);
  });

  test("a link to anything but an automation is refused without asking", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const before = await stored(page);
    for (const entity of ["switch.reservoir_pump", "script.water_everything", "automation.Bad Id"]) {
      const zones = before.zones.map((z) => (z.id === "garden" ? { ...z, automations: [...(z.automations ?? []), { id: "a99", entity, group: "control" }] } : z));
      const r = await save(frame, { zones, devices: before.devices }, before.revision);
      expect(r.ok).toBe(false);
      expect(r.error).toContain("isn't an automation this panel can switch");
    }
    expect(await hostDialogOpen(page)).toBe(false);
    expect((await stored(page)).revision).toBe(before.revision);
  });

  test("the room's alert repeat rate is set on its linked helper, inside the helper's own limits", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    expect((await send(frame, "setting", { name: "alertRepeat", value: 30 })).ok).toBe(true);
    expect((await calls(page)).map((c) => [c.domain, c.service, c.data])).toEqual([["input_number", "set_value", { entity_id: REPEAT, value: 30 }]]);
    await expect.poll(() => state(page, REPEAT)).toBe("30");
    expect((await send(frame, "setting", { name: "alertRepeat", value: 500 })).error).toContain("between 0 and 120");
    expect((await send(frame, "setting", { name: "alertRepeat", value: 2.5 })).error).toContain("in steps of 1");
    /* It belongs to the room, so it isn't a zone's setting. */
    expect((await send(frame, "setting", { zone: "garden", name: "alertRepeat", value: 5 })).error).toContain("Not a setting");
    expect((await calls(page)).length).toBe(1);
  });

  test("a save that sends no room settings keeps the ones stored", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const before = await stored(page);
    expect(before.room).toEqual({ alertRepeat: REPEAT });
    const zones = before.zones.map((z) => (z.id === "garden" ? { ...z, description: "Flowering tent" } : z));
    expect((await save(frame, { zones, devices: before.devices }, before.revision)).ok).toBe(true);
    const after = await stored(page);
    expect(after.revision).toBe(before.revision + 1);
    expect(after.room).toEqual({ alertRepeat: REPEAT });
    expect((await send(frame, "setting", { name: "alertRepeat", value: 20 })).ok).toBe(true);
  });

  test("linking another helper for the room asks first, and unlinking never does", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const before = await stored(page);
    const other = "input_number.spare_vpd_threshold";
    const answer = save(frame, { zones: before.zones, devices: before.devices, room: { alertRepeat: other } }, before.revision);
    await expect.poll(() => hostDialogOpen(page)).toBe(true);
    const text = await hostDialogText(page);
    expect(text).toContain(other);
    expect(text).toContain("Every alert's repeat rate comes from it.");
    await page.keyboard.press("Escape");
    expect((await answer).ok).toBe(false);
    expect((await stored(page)).room).toEqual({ alertRepeat: REPEAT });
    expect((await save(frame, { zones: before.zones, devices: before.devices, room: {} }, before.revision)).ok).toBe(true);
    expect(await hostDialogOpen(page)).toBe(false);
    expect((await stored(page)).room).toEqual({});
    expect((await send(frame, "setting", { name: "alertRepeat", value: 20 })).error).toContain("isn't linked to a helper");
    /* Anything but a number helper is refused outright. */
    const now = await stored(page);
    const bad = await save(frame, { zones: now.zones, devices: now.devices, room: { alertRepeat: "switch.reservoir_pump" } }, now.revision);
    expect(bad.error).toContain("can only link to a number helper");
    expect(await hostDialogOpen(page)).toBe(false);
  });

  test("a helper a zone links already is asked about again for the room, but not the other way round", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const before = await stored(page), used = "input_number.garden_day_temperature_max_threshold";
    expect(JSON.stringify(before.zones.find((z) => z.id === "garden"))).toContain(used);
    const link = () => save(frame, { zones: before.zones, devices: before.devices, room: { alertRepeat: used } }, before.revision);
    const no = link();
    await expect.poll(() => hostDialogOpen(page)).toBe(true);
    const text = await hostDialogText(page);
    expect(text).toContain(used);
    expect(text).toContain("Its value can be changed. Every alert's repeat rate comes from it.");
    /* Other helpers stay folded away until asked for; this one is shown. */
    expect(await hostDialogOpen(page, "DETAILS")).toBe(true);
    await page.keyboard.press("Escape");
    expect((await no).ok).toBe(false);
    expect((await stored(page)).room).toEqual({ alertRepeat: REPEAT });
    const yes = link();
    await allow(page);
    expect((await yes).ok).toBe(true);
    const now = await stored(page);
    expect(now.room).toEqual({ alertRepeat: used });
    /* Saved again as it is, it asks nothing more. */
    expect((await save(frame, { zones: now.zones, devices: now.devices, room: now.room }, now.revision)).ok).toBe(true);
    expect(await hostDialogOpen(page)).toBe(false);
  });
});
