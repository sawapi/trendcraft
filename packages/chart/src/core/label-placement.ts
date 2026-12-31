/**
 * Label placement: puts text labels where they cover neither each other nor
 * the marks on the chart, and leaves out the ones that have no free spot.
 */

import type { PaneRect } from "./types";

/** `[left, top, right, bottom]` in pixels. */
export type Box = readonly [number, number, number, number];

export type PlaceableLabel = {
  /** Identifies the label from one frame to the next. */
  key: string;
  width: number;
  height: number;
  /** Top-left corners to try, best first. */
  spots: readonly (readonly [x: number, y: number])[];
};

/** Free space kept around a label, in pixels. */
const GAP = 1;
/** Side of the square cells that boxes are filed under, in pixels. */
const CELL = 32;

/** The cells under the part of `box` inside `pane`. */
function cellsUnder(box: Box, pane: PaneRect): number[] {
  const cells: number[] = [];
  const right = Math.min(box[2], pane.x + pane.width) / CELL;
  const bottom = Math.min(box[3], pane.y + pane.height) / CELL;
  for (let i = Math.floor(Math.max(box[0], pane.x) / CELL); i <= right; i++) {
    for (let j = Math.floor(Math.max(box[1], pane.y) / CELL); j <= bottom; j++) {
      cells.push(i * 4096 + j);
    }
  }
  return cells;
}

/**
 * Choose a spot for each label, in the order given: the first of its `spots`
 * that lies inside the pane and is clear of `obstacles` and of the labels
 * before it. A label with no such spot is left out.
 *
 * Returns the index of the spot chosen per label key. Pass the result of the
 * last frame as `previous`: a label keeps its spot while that stays free, so
 * labels do not jump around as the chart pans.
 */
export function placeLabels(
  labels: readonly PlaceableLabel[],
  obstacles: readonly Box[],
  pane: PaneRect,
  previous?: ReadonlyMap<string, number>,
): Map<string, number> {
  // Boxes filed by the cells they touch, to compare a label only with the ones
  // nearby.
  const taken = new Map<number, Box[]>();
  const take = (box: Box) => {
    for (const cell of cellsUnder(box, pane)) {
      const filed = taken.get(cell);
      if (filed) filed.push(box);
      else taken.set(cell, [box]);
    }
  };
  const isFree = (box: Box) =>
    !cellsUnder(box, pane).some((cell) =>
      taken
        .get(cell)
        ?.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]),
    );
  obstacles.forEach(take);
  const chosen = new Map<string, number>();

  for (const { key, width, height, spots } of labels) {
    if (chosen.has(key)) continue;
    const tryAt = (index: number): boolean => {
      const spot = spots[index];
      if (!spot) return false;
      const [x, y] = spot;
      const box: Box = [x - GAP, y - GAP, x + width + GAP, y + height + GAP];
      const inside =
        box[0] >= pane.x &&
        box[1] >= pane.y &&
        box[2] <= pane.x + pane.width &&
        box[3] <= pane.y + pane.height;
      if (!inside || !isFree(box)) return false;
      take(box);
      chosen.set(key, index);
      return true;
    };
    if (!tryAt(previous?.get(key) ?? -1)) spots.some((_, index) => tryAt(index));
  }
  return chosen;
}
