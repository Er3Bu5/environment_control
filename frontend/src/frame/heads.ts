/* When a zone card's combine note doesn't fit beside its name it wraps under it, and that card's tracks would start lower
   than its neighbour's. So every head in a visual row takes the tallest one's height, as the design mock's levelHeads does.

   Given each head's natural box (its min-height cleared), the min-height each needs, or null where it is already the
   tallest in its row. Heads share a row when their tops round to the same pixel. */
export function levelledHeights(boxes: { top: number; height: number }[]): (number | null)[] {
  const tallest = new Map<number, number>();
  for (const b of boxes) tallest.set(Math.round(b.top), Math.max(tallest.get(Math.round(b.top)) ?? 0, b.height));
  return boxes.map((b) => {
    const t = tallest.get(Math.round(b.top)) ?? 0;
    return t > b.height + 0.5 ? t : null;
  });
}

/* A row the cards don't fill keeps them at their width and centres them as a group, rather than leaving the gap at the
   right (#187). Which row a card lands on hangs on every card before it and on how many columns there are, a stacked
   family filling in round itself, so it is read off the laid-out grid rather than worked out in CSS, as the design
   mock's centreRows does.

   Given the grid's box and each item's box (any shift cleared), how far each item moves right, or null where it stays.
   A row beside a stacked family, which reaches down into it from above, is left where it is. */
export function rowShifts(grid: { left: number; right: number }, boxes: { top: number; bottom: number; left: number; right: number }[]): (number | null)[] {
  const shifts: (number | null)[] = boxes.map(() => null);
  for (const top of new Set(boxes.map((b) => Math.round(b.top)))) {
    if (boxes.some((b) => Math.round(b.top) < top && b.bottom > top + 1)) continue;
    const row = boxes.filter((b) => Math.round(b.top) === top);
    const shift = Math.round((grid.left + grid.right - Math.min(...row.map((b) => b.left)) - Math.max(...row.map((b) => b.right))) / 2);
    if (shift > 1) boxes.forEach((b, i) => { if (Math.round(b.top) === top) shifts[i] = shift; });
  }
  return shifts;
}
