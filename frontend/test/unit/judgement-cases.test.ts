/* The backend's copy of the panel's judgement, which works out Activity's climate rows, is held to these same answers
   (tests/test_activity_climate.py), so a row in Activity can never disagree with the pills and the dot. */
import { describe, expect, it } from "vitest";
import { type Method, METHODS } from "../../src/frame/mapping";
import { bandState, combine, readVpd } from "../../src/frame/readings";
import cases from "../../../tests/judgement-cases.json";

type Cases = {
  combine: { method: string; xs: number[]; expected: number | null }[];
  bandState: { band: (number | null)[]; v: number | null; expected: string }[];
  calcVpd: { t: number; rh: number; leaf: number; expected: number | null }[];
};
const CASES: Cases = cases;

describe("the judgement the backend copies", () => {
  it.each(CASES.combine)("combines $xs by $method", ({ method, xs, expected }) => {
    expect(method in METHODS).toBe(true);
    expect(combine(method as Method, xs)).toBe(expected);
  });
  it.each(CASES.bandState)("judges $v against $band", ({ band, v, expected }) => {
    expect(bandState(band, v, true)).toBe(expected);
  });
  it.each(CASES.calcVpd)("works out VPD at $t and $rh with offset $leaf", ({ t, rh, leaf, expected }) => {
    const got = readVpd(t, rh, leaf);
    if (expected === null) expect(got).toBeNull();
    else expect(got).toBeCloseTo(expected, 12);
  });
});
