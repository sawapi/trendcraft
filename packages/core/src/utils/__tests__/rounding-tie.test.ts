import { describe, expect, it } from "vitest";
import { isRoundingTie, priceMove } from "../rounding-tie";

describe("isRoundingTie", () => {
  it("ties equal prices computed one rounding step apart", () => {
    const a = (66.12 + 66.0 + 66.06) / 3;
    const b = (66.1 + 65.98 + 66.1) / 3;
    expect(a).not.toBe(b);
    expect(isRoundingTie(a, b)).toBe(true);
    expect(isRoundingTie(b, a)).toBe(true);
    expect(isRoundingTie(-a, -b)).toBe(true);
  });

  it.each([1e-8, 1, 66.06, 1e6, 1e11])("spans 1e-14 of the sum at %d", (price) => {
    expect(isRoundingTie(price, price * (1 + 1.8e-14))).toBe(true);
    expect(isRoundingTie(price, price * (1 + 2.3e-14))).toBe(false);
  });

  it("handles zero and opposite signs", () => {
    expect(isRoundingTie(0, 0)).toBe(true);
    expect(isRoundingTie(0, 1e-8)).toBe(false);
    expect(isRoundingTie(-1, 1)).toBe(false);
  });
});

describe("priceMove", () => {
  it("is exactly 0 for a rounding tie and the difference otherwise", () => {
    expect(priceMove(0.1 + 0.2, 0.3)).toBe(0);
    expect(priceMove(66.5, 66.25)).toBe(0.25);
    expect(priceMove(66.25, 66.5)).toBe(-0.25);
  });
});
