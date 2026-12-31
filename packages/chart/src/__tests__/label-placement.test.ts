import { describe, expect, it } from "vitest";
import { type PlaceableLabel, placeLabels } from "../core/label-placement";
import type { PaneRect } from "../core/types";

const pane = { id: "main", x: 0, y: 0, width: 200, height: 100 } as PaneRect;

const label = (key: string, ...spots: [number, number][]): PlaceableLabel => ({
  key,
  width: 20,
  height: 10,
  spots,
});
const place = (...args: Parameters<typeof placeLabels>) => Object.fromEntries(placeLabels(...args));

describe("placeLabels", () => {
  it("puts a label at its first free spot", () => {
    const labels = [label("a", [10, 10], [50, 10]), label("b", [15, 12], [60, 10], [100, 10])];
    // b's first spot is under a; its second is free, as a took its own first.
    expect(place(labels, [], pane)).toEqual({ a: 0, b: 1 });
    // An obstacle on that one too sends b to its third.
    expect(place(labels, [[70, 0, 72, 40]], pane)).toEqual({ a: 0, b: 2 });
  });

  it("leaves out a label with no free spot, and the later one gives way", () => {
    expect(place([label("a", [10, 10]), label("b", [15, 12])], [], pane)).toEqual({ a: 0 });
    expect(place([label("b", [15, 12]), label("a", [10, 10])], [], pane)).toEqual({ b: 0 });
  });

  it("places a label given twice once", () => {
    const labels = [label("a", [10, 10], [50, 10]), label("a", [10, 10], [50, 10])];
    expect(place(labels, [], pane)).toEqual({ a: 0 });
  });

  it("keeps a pixel between labels", () => {
    expect(place([label("a", [10, 10]), label("b", [31, 10])], [], pane)).toEqual({ a: 0 });
    expect(place([label("a", [10, 10]), label("b", [32, 10])], [], pane)).toEqual({ a: 0, b: 0 });
  });

  it("keeps labels inside the pane", () => {
    const outside: [number, number][] = [
      [-5, 10],
      [185, 10],
      [10, -5],
      [10, 95],
      [Number.NaN, 10],
      [10, Number.POSITIVE_INFINITY],
    ];
    expect(place([label("a", ...outside, [50, 50])], [], pane)).toEqual({ a: 6 });
    expect(place([label("a", ...outside)], [], pane)).toEqual({});
  });

  it("works in a pane away from the origin", () => {
    const lower = { ...pane, y: 300 };
    expect(place([label("a", [10, 10], [10, 310])], [], lower)).toEqual({ a: 1 });
    expect(place([label("a", [10, 310])], [[0, 312, 200, 313]], lower)).toEqual({});
  });

  it("sees obstacles that reach past the pane, however far", () => {
    const line = [Number.NEGATIVE_INFINITY, 14, 1e9, 15] as const;
    expect(place([label("a", [150, 10], [150, 40])], [line], pane)).toEqual({ a: 1 });
  });

  it("keeps the previous spot while it is free", () => {
    const labels = [label("a", [10, 10], [50, 10], [90, 10])];
    expect(place(labels, [], pane, new Map([["a", 2]]))).toEqual({ a: 2 });
    expect(place(labels, [[90, 10, 95, 12]], pane, new Map([["a", 2]]))).toEqual({ a: 0 });
    // A spot the label no longer has.
    expect(place(labels, [], pane, new Map([["a", 7]]))).toEqual({ a: 0 });
  });

  it("matches a check of every pair on a crowded pane", () => {
    let seed = 7;
    const rnd = (n: number) => {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647) * n;
    };
    const big = { ...pane, width: 600, height: 400 };
    const obstacles = Array.from({ length: 150 }, () => {
      const [x, y] = [rnd(600), rnd(400)];
      return [x, y, x + rnd(8), y + rnd(60)] as const;
    });
    const labels = Array.from({ length: 200 }, (_, i) =>
      label(`${i}`, [rnd(600), rnd(400)], [rnd(600), rnd(400)], [rnd(600), rnd(400)]),
    );

    const taken: (readonly number[])[] = [...obstacles];
    const expected: Record<string, number> = {};
    for (const { key, spots } of labels) {
      const index = spots.findIndex(([x, y]) => {
        const [l, t, r, b] = [x - 1, y - 1, x + 21, y + 11];
        return (
          l >= 0 &&
          t >= 0 &&
          r <= 600 &&
          b <= 400 &&
          !taken.some((o) => l < o[2] && r > o[0] && t < o[3] && b > o[1])
        );
      });
      if (index < 0) continue;
      const [x, y] = spots[index];
      taken.push([x - 1, y - 1, x + 21, y + 11]);
      expected[key] = index;
    }

    const placed = place(labels, obstacles, big);
    expect(placed).toEqual(expected);
    const count = Object.keys(placed).length;
    expect(count).toBeGreaterThan(50);
    expect(count).toBeLessThan(200);
  });
});
