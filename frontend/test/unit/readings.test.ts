import { describe, expect, it } from "vitest";
import { type HaState, type Metric, type SensorReading, type StoredSensor, ago, calcVpd, combine, healthOf, historyMetrics, isDay, isProblem, isRed, leafOf, noLightSensor, numberOf, opensOn, readSensor, zoneReading, zoneVerdict } from "../../src/frame/readings";

const NOW = Date.parse("2026-11-10T12:00:00Z");
const fresh = new Date(NOW - 10_000).toISOString();
const old = new Date(NOW - 20 * 60_000).toISOString();
const st = (state: string, at: string | null = fresh): HaState => ({ state, attributes: {}, at });

const board = (over: Partial<StoredSensor> = {}): StoredSensor => ({
  id: "b1",
  name: "Left",
  kind: "env",
  entities: { temperature: "sensor.t", humidity: "sensor.h", light: "sensor.l" },
  avg: true,
  ...over,
});

describe("a reading is a number or no data", () => {
  it("never turns unknown, unavailable, empty or text into a number", () => {
    for (const s of ["unknown", "unavailable", "", "on"]) expect(numberOf(st(s))).toBeNull();
    expect(numberOf(st("24.1"))).toBe(24.1);
    expect(numberOf(undefined)).toBeNull();
  });

  it("calls a reading that hasn't updated for ten minutes stale", () => {
    expect(healthOf(st("24", fresh), NOW)).toBe("ok");
    expect(healthOf(st("24", old), NOW)).toBe("stale");
    expect(healthOf(st("unavailable"), NOW)).toBe("dead");
  });
});

describe("one sensor", () => {
  it("works out VPD from its temperature, humidity and offset when it has no VPD entity", () => {
    const states = { "sensor.t": st("25"), "sensor.h": st("60"), "sensor.l": st("41200") };
    const r = readSensor(board({ leaf: -1 }), states, NOW);
    expect(r.health).toBe("ok");
    expect(r.values.vpd).toBeCloseTo(calcVpd(25, 60, -1), 6);
    expect(r.values.light).toBe(41200);
  });

  it("takes its board's VPD and offset where it has them", () => {
    const states = { "sensor.t": st("25"), "sensor.h": st("60"), "sensor.v": st("1.11"), "number.o": st("-1.5") };
    const s = board({ entities: { temperature: "sensor.t", humidity: "sensor.h", vpd: "sensor.v" }, leafEntity: "number.o", leaf: 0.5 });
    expect(readSensor(s, states, NOW).values.vpd).toBe(1.11);
    expect(leafOf(s, states)).toBe(-1.5);
    expect(leafOf({ ...s, leafUnused: true }, states)).toBe(0.5);
    expect(leafOf(board(), states)).toBe(0);
  });

  it("is dead when its temperature or humidity is, and then gives no VPD either", () => {
    const states = { "sensor.t": st("unavailable"), "sensor.h": st("60") };
    const r = readSensor(board(), states, NOW);
    expect([r.health, r.values.temperature, r.values.humidity, r.values.vpd]).toEqual(["dead", null, 60, null]);
  });

  it("is stale when a reading stopped updating, and a stale reading counts for nothing", () => {
    const states = { "sensor.t": st("25", old), "sensor.h": st("60") };
    const r = readSensor(board(), states, NOW);
    expect([r.health, r.values.temperature, r.values.vpd]).toEqual(["stale", null, null]);
  });
});

describe("a zone", () => {
  it("combines its counted live sensors by its method, naming the dead and the left out", () => {
    const a = { id: "a", name: "A", counted: true, health: "ok" as const, values: { temperature: 24 }, reads: ["temperature"] as Metric[], at: fresh };
    const b = { id: "b", name: "B", counted: true, health: "ok" as const, values: { temperature: 26 }, reads: ["temperature"] as Metric[], at: fresh };
    const c = { id: "c", name: "C", counted: true, health: "dead" as const, values: { temperature: null }, reads: ["temperature"] as Metric[], at: fresh };
    const d = { id: "d", name: "D", counted: false, health: "ok" as const, values: { temperature: 30 }, reads: ["temperature"] as Metric[], at: fresh };
    const z = zoneReading([a, b, c, d], "temperature", "mean");
    expect(z.value).toBe(25);
    expect([z.used.map((s) => s.id), z.missing.map((s) => s.id), z.notCounted.map((s) => s.id)]).toEqual([["a", "b"], ["c"], ["d"]]);
    expect(zoneReading([c], "temperature", "mean").value).toBeNull();
  });

  it("combines by average, median, highest or lowest", () => {
    expect(combine("mean", [1, 2, 6])).toBe(3);
    expect(combine("median", [1, 2, 6])).toBe(2);
    expect(combine("median", [1, 2, 4, 6])).toBe(3);
    expect(combine("highest", [1, 2, 6])).toBe(6);
    expect(combine("lowest", [1, 2, 6])).toBe(1);
    expect(combine("mean", [])).toBeNull();
  });
});

describe("time", () => {
  it("tells day from night when the photoperiod crosses midnight, and when it doesn't", () => {
    expect(isDay(7 * 60, 19 * 60, 12 * 60)).toBe(true);
    expect(isDay(7 * 60, 19 * 60, 20 * 60)).toBe(false);
    expect(isDay(16 * 60, 10 * 60, 2 * 60)).toBe(true);
    expect(isDay(16 * 60, 10 * 60, 12 * 60)).toBe(false);
  });

  it("says how long ago in words", () => {
    expect(ago(fresh, NOW)).toBe("reported 10 seconds ago");
    expect(ago(old, NOW)).toBe("reported 20 minutes ago");
    expect(ago(null, NOW)).toBe("never reported");
  });
});

describe("a zone with no light sensor has no light reading, which isn't darkness", () => {
  const dark = board({ entities: { temperature: "sensor.t", humidity: "sensor.h", vpd: "sensor.v" } });
  it("is a zone whose sensors map no light entity, not one with no sensors yet or one whose light is only offline", () => {
    expect(noLightSensor([dark])).toBe(true);
    expect(noLightSensor([dark, { ...dark, id: "s1", kind: "soil", entities: { moisture: "sensor.m" } }])).toBe(true);
    expect(noLightSensor([])).toBe(false);
    expect(noLightSensor([board({ entities: {} })])).toBe(false);
    expect(noLightSensor([dark, board({ id: "b2" })])).toBe(false);
    expect(noLightSensor([board()])).toBe(false);
  });

  it("offers no Light graph, and one set to open on Light opens on Temperature", () => {
    expect(historyMetrics(true)).toEqual(["temperature", "humidity", "vpd"]);
    expect(historyMetrics(false)).toEqual(["temperature", "humidity", "vpd", "light"]);
    expect([opensOn(true, "light"), opensOn(true, "vpd"), opensOn(false, "light")]).toEqual(["temperature", "vpd", "light"]);
  });
});

describe("a zone's state dot judges every counted sensor as well as the combined figures (#191)", () => {
  const BANDS = { temperature: [18, 20, 24, 28, 30], humidity: [40, 50, 60, 70, 80], vpd: [0.4, 0.8, 1, 1.2, 1.6] };
  const LIMITS = { bands: { day: BANDS, night: { ...BANDS, temperature: [12, 14, 16, 18, 20] } } };
  const ALL: Metric[] = ["temperature", "humidity", "vpd"];
  const sensor = (name: string, t: number | null, h: number | null, vpd: number | null, over: Partial<SensorReading> = {}): SensorReading => ({
    id: name, name, counted: true, health: "ok", values: { temperature: t, humidity: h, vpd }, reads: ALL, at: fresh, ...over,
  });
  const verdict = (sensors: SensorReading[], period: "day" | "night" | null = "day", judged = true) => zoneVerdict(sensors, "mean", LIMITS, period, judged);

  it("is green when every sensor and every combined figure is ideal", () => {
    expect(verdict([sensor("Left", 22, 60, 1), sensor("Right", 23, 62, 1.1)])).toMatchObject({ state: "ok", words: "Ideal" });
  });

  it("is red, naming the sensor, when one sensor is critical while the combined figure is ideal", () => {
    const v = verdict([sensor("Environment left", 22, 85, 1), sensor("Environment right", 22, 55, 1)]);
    expect(v.state).toBe("crit");
    expect(v.words).toBe("Critical: Environment left humidity");
    expect(v.causes.filter((c) => c.state !== "ok").map((c) => [c.sensor?.name ?? null, c.k, c.state])).toEqual([["Environment left", "humidity", "crithigh"]]);
  });

  it("names nothing more when the combined figure shows the problem, and lists it once", () => {
    const v = verdict([sensor("Left", 22, 85, 1), sensor("Right", 22, 83, 1)]);
    expect(v).toMatchObject({ state: "crit", words: "Critical" });
    expect(v.causes.filter((c) => c.state !== "ok").map((c) => [c.sensor?.name ?? null, c.k, c.state])).toEqual([[null, "humidity", "crithigh"]]);
  });

  it("is amber, naming the sensor, when one sensor is outside ideal and nothing is critical", () => {
    const v = verdict([sensor("Left", 22, 60, 1.3), sensor("Right", 22, 60, 0.9)]);
    expect(v).toMatchObject({ state: "warn", words: "Outside ideal zone: Left VPD" });
  });

  it("joins several sensors and counts past two", () => {
    const hot = (n: string) => sensor(n, 29, 60, 1);
    expect(verdict([hot("A"), sensor("B", 22, 60, 1.3), sensor("C", 19, 60, 1), sensor("D", 22, 60, 1), sensor("E", 22, 60, 1)]).words).toBe("Outside ideal zone: A temperature, B VPD and 1 more");
    expect(verdict([sensor("A", 29, 72, 1), sensor("B", 21, 55, 1), sensor("C", 22, 60, 1)]).words).toBe("Outside ideal zone: A temperature and humidity");
  });

  it("is red, saying no data, when a reading the zone should have is missing and everything else is ideal (#232)", () => {
    const v = verdict([sensor("Left", 22, 60, 1), sensor("Right", null, null, null, { health: "dead" })]);
    expect(v).toMatchObject({ state: "dead", words: "No data: Right" });
    expect(verdict([sensor("Left", 22, 60, 1), sensor("Right", 22, null, null)]).words).toBe("No data: Right humidity and VPD");
    expect(v.causes.filter((c) => isRed(c.state)).map((c) => [c.sensor?.name ?? null, c.k])).toEqual([["Right", "temperature"], ["Right", "humidity"], ["Right", "vpd"]]);
  });

  it("is red, saying no data, when a sensor is missing beside a reading outside ideal, where it used to be amber", () => {
    const v = verdict([sensor("Left", 22, 75, 1), sensor("Right", null, null, null, { health: "dead" })]);
    expect(v).toMatchObject({ state: "dead", words: "No data: Right" });
    expect(v.causes.filter((c) => isProblem(c.state) && !isRed(c.state)).map((c) => [c.sensor?.name ?? null, c.k, c.state])).toEqual([[null, "humidity", "high"]]);
  });

  it("is red, saying no data, when every reading is missing, with the zone's own figures as the causes", () => {
    const v = verdict([sensor("Left", null, null, null, { health: "dead" }), sensor("Right", null, null, null, { health: "dead" })]);
    expect(v).toMatchObject({ state: "dead", words: "No data" });
    expect(v.causes.filter((c) => isProblem(c.state)).map((c) => [c.sensor?.name ?? null, c.k, c.state])).toEqual(ALL.map((k) => [null, k, "dead"]));
    expect(verdict([], "day", true)).toMatchObject({ state: "dead", words: "No data" });
  });

  it("is red when a reading is missing and another is critical", () => {
    expect(verdict([sensor("Left", 31, 60, 1), sensor("Right", null, null, null, { health: "dead" })])).toMatchObject({ state: "crit", words: "Critical" });
  });

  it("doesn't judge a sensor left out by choice, or a reading a sensor doesn't map", () => {
    expect(verdict([sensor("Left", 22, 60, 1), sensor("Spare", 35, 95, 2, { counted: false })]).state).toBe("ok");
    expect(verdict([sensor("Left", 22, 60, 1), sensor("Probe", 22, null, null, { reads: ["temperature"] })]).state).toBe("ok");
  });

  it("judges against the night's limits at night", () => {
    const zone = [sensor("Left", 22, 60, 1)];
    expect(verdict(zone, "day").state).toBe("ok");
    expect(verdict(zone, "night")).toMatchObject({ state: "crit", words: "Critical" });
  });

  it("is a ring saying no targets yet whenever it isn't judged, with a reading or without one (#232)", () => {
    expect(verdict([sensor("Left", 22, 60, 1)], "day", false)).toMatchObject({ state: "unset", words: "No targets yet" });
    expect(verdict([], "day", false)).toMatchObject({ state: "unset", words: "No targets yet" });
    expect(verdict([sensor("Left", null, null, null, { health: "dead" })], "day", false)).toMatchObject({ state: "unset", words: "No targets yet" });
    expect(verdict([], null, true)).toMatchObject({ state: "unset", words: "No targets yet" });
  });

  it("lists critical and missing readings under Critical and only Low or High outside it", () => {
    expect((["critlow", "crithigh", "dead"] as const).every((x) => isProblem(x) && isRed(x))).toBe(true);
    expect((["low", "high"] as const).every((x) => isProblem(x) && !isRed(x))).toBe(true);
    expect((["ok", "unset"] as const).some((x) => isProblem(x) || isRed(x))).toBe(false);
  });
});
