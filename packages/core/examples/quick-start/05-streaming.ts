/**
 * 05 — Streaming Pipeline
 *
 * Process candles one-by-one with incremental indicators and streaming conditions.
 * Run (from packages/core): pnpm exec tsx examples/quick-start/05-streaming.ts
 */
import { incremental, type NormalizedCandle, streaming } from "../../src";

// Generate 100 candles
function generateCandles(count: number): NormalizedCandle[] {
  const candles: NormalizedCandle[] = [];
  let price = 150;
  const baseTime = Date.now() - count * 60_000;

  for (let i = 0; i < count; i++) {
    // Create trend cycles for signal generation
    const cycle = Math.sin((i / count) * Math.PI * 6) * 0.8;
    const change = cycle + (Math.random() - 0.5) * 2;
    const open = price;
    const close = price + change;
    const high = Math.max(open, close) + Math.random() * 1.5;
    const low = Math.min(open, close) - Math.random() * 1.5;
    const volume = Math.floor(100_000 + Math.random() * 200_000);

    candles.push({ time: baseTime + i * 60_000, open, high, low, close, volume });
    price = close;
  }
  return candles;
}

// --- Build streaming pipeline ---
const pipeline = streaming.createPipeline({
  indicators: [
    {
      name: "rsi",
      create: (s) => incremental.createRsi({ period: 14 }, incremental.restoreState(s)),
    },
    {
      name: "ema9",
      create: (s) => incremental.createEma({ period: 9 }, incremental.restoreState(s)),
    },
    {
      name: "ema21",
      create: (s) => incremental.createEma({ period: 21 }, incremental.restoreState(s)),
    },
    {
      name: "bb",
      create: (s) =>
        incremental.createBollingerBands({ period: 20, stdDev: 2 }, incremental.restoreState(s)),
    },
  ],
  // Simple crossover entry — easy to trigger with 100 candles.
  // For stricter filtering, combine with RSI:
  //   streaming.and(streaming.rsiBelow(35, "rsi"), streaming.crossOver(...))
  entry: streaming.crossOver(
    (snapshot) => streaming.getNumber(snapshot, "ema9"),
    (snapshot) => streaming.getNumber(snapshot, "ema21"),
  ),
  exit: streaming.crossUnder(
    (snapshot) => streaming.getNumber(snapshot, "ema9"),
    (snapshot) => streaming.getNumber(snapshot, "ema21"),
  ),
});

// --- Process candles one by one ---
const candles = generateCandles(100);
let entryCount = 0;
let exitCount = 0;

console.log("=== Streaming Pipeline ===\n");

for (const candle of candles) {
  const result = pipeline.next(candle);

  if (result.entrySignal) {
    entryCount++;
    const time = new Date(candle.time).toISOString().slice(11, 19);
    const rsiVal = result.snapshot.rsi;
    console.log(
      `  ENTRY @ ${time}  Close=${candle.close.toFixed(2)}  RSI=${typeof rsiVal === "number" ? rsiVal.toFixed(1) : "—"}`,
    );
  }

  if (result.exitSignal) {
    exitCount++;
    const time = new Date(candle.time).toISOString().slice(11, 19);
    const rsiVal = result.snapshot.rsi;
    console.log(
      `  EXIT  @ ${time}  Close=${candle.close.toFixed(2)}  RSI=${typeof rsiVal === "number" ? rsiVal.toFixed(1) : "—"}`,
    );
  }
}

console.log(`\nProcessed ${candles.length} candles: ${entryCount} entries, ${exitCount} exits.`);
console.log("Pipeline state is preserved — ready for the next candle.");
