import { describe, expect, it } from "vitest";
import { levelledHeights, rowShifts } from "../../src/frame/heads";

describe("levelledHeights", () => {
  it("gives every head in a row the tallest one's height", () => {
    expect(levelledHeights([{ top: 100, height: 24 }, { top: 100.3, height: 48 }, { top: 100, height: 24 }])).toEqual([48, null, 48]);
  });
  it("levels each row on its own", () => {
    expect(levelledHeights([{ top: 100, height: 24 }, { top: 100, height: 30 }, { top: 400, height: 50 }, { top: 400, height: 24 }])).toEqual([30, null, null, 50]);
  });
  it("leaves heads alone that differ by under half a pixel, so rounding never sets a height", () => {
    expect(levelledHeights([{ top: 0, height: 24 }, { top: 0, height: 24.4 }])).toEqual([null, null]);
  });
  it("has nothing to do for no heads or one", () => {
    expect(levelledHeights([])).toEqual([]);
    expect(levelledHeights([{ top: 0, height: 24 }])).toEqual([null]);
  });
});

describe("rowShifts", () => {
  const grid = { left: 0, right: 1212 };
  const card = (top: number, left: number, right: number, bottom = top + 300) => ({ top, bottom, left, right });
  it("centres a card alone on its row and leaves a full row where it is", () => {
    expect(rowShifts(grid, [card(0, 0, 600), card(312, 0, 600), card(312, 612, 1212)])).toEqual([306, null, null]);
  });
  it("centres a short row of two as a group", () => {
    const wide = { left: 0, right: 2124 };
    expect(rowShifts(wide, [card(0, 0, 700), card(0, 712, 1412), card(0, 1424, 2124), card(312, 0, 700), card(312, 712, 1412)])).toEqual([null, null, null, 356, 356]);
  });
  it("leaves a row alone that a stacked family reaches down into from above", () => {
    expect(rowShifts(grid, [card(0, 0, 600, 612), card(0, 612, 1212), card(312, 612, 1212)])).toEqual([null, null, null]);
  });
  it("leaves alone a row a pixel short of centre, so rounding never moves a card", () => {
    expect(rowShifts(grid, [card(0, 0, 1210)])).toEqual([null]);
  });
});
