/**
 * Consistency Tests
 *
 * Verifies that incremental indicators produce identical output to batch functions.
 * This is the most critical test for the incremental API.
 */

import { describe, expect, it } from "vitest";
import type {
  BollingerBandsValue,
  ChandelierExitValue,
  MacdValue,
  NormalizedCandle,
  VolumeAnomalyValue,
  VolumeTrendValue,
} from "../../../types";
import type { AroonValue } from "../../momentum/aroon";
import { aroon } from "../../momentum/aroon";
import { cci } from "../../momentum/cci";
import type { ConnorsRsiValue } from "../../momentum/connors-rsi";
import { connorsRsi } from "../../momentum/connors-rsi";
import type { DmiValue } from "../../momentum/dmi";
import { dmi } from "../../momentum/dmi";
import { macd } from "../../momentum/macd";
import { roc } from "../../momentum/roc";
import { rsi } from "../../momentum/rsi";
import type { StochRsiValue } from "../../momentum/stoch-rsi";
import { stochRsi } from "../../momentum/stoch-rsi";
import type { StochasticsValue } from "../../momentum/stochastics";
import { stochastics } from "../../momentum/stochastics";
import type { TrixValue } from "../../momentum/trix";
import { trix } from "../../momentum/trix";
import { williamsR } from "../../momentum/williams-r";
import { ema } from "../../moving-average/ema";
import type { EmaRibbonValue } from "../../moving-average/ema-ribbon";
import { emaRibbon } from "../../moving-average/ema-ribbon";
import { hma } from "../../moving-average/hma";
import { kama } from "../../moving-average/kama";
import { mcginleyDynamic } from "../../moving-average/mcginley-dynamic";
import { sma } from "../../moving-average/sma";
import { vwma } from "../../moving-average/vwma";
import { wma } from "../../moving-average/wma";
import type { IchimokuValue } from "../../trend/ichimoku";
import { ichimoku } from "../../trend/ichimoku";
import type { ParabolicSarValue } from "../../trend/parabolic-sar";
import { parabolicSar } from "../../trend/parabolic-sar";
import type { SupertrendValue } from "../../trend/supertrend";
import { supertrend } from "../../trend/supertrend";
import type { VortexValue } from "../../trend/vortex";
import { vortex } from "../../trend/vortex";
import { atr } from "../../volatility/atr";
import { bollingerBands } from "../../volatility/bollinger-bands";
import { chandelierExit } from "../../volatility/chandelier-exit";
import { choppinessIndex } from "../../volatility/choppiness-index";
import type { DonchianValue } from "../../volatility/donchian-channel";
import { donchianChannel } from "../../volatility/donchian-channel";
import type { KeltnerChannelValue } from "../../volatility/keltner-channel";
import { keltnerChannel } from "../../volatility/keltner-channel";
import { adl } from "../../volume/adl";
import { cmf } from "../../volume/cmf";
import { elderForceIndex } from "../../volume/elder-force-index";
import { mfi } from "../../volume/mfi";
import { obv } from "../../volume/obv";
import { twap } from "../../volume/twap";
import { volumeAnomaly } from "../../volume/volume-anomaly";
import { volumeTrend } from "../../volume/volume-trend";
import type { VwapValue } from "../../volume/vwap";
import { vwap } from "../../volume/vwap";
import { processAll } from "../bridge";
import type { AroonValue as IncrementalAroonValue } from "../momentum/aroon";
import { createAroon } from "../momentum/aroon";
import { createCci } from "../momentum/cci";
import type { ConnorsRsiValue as IncrementalConnorsRsiValue } from "../momentum/connors-rsi";
import { createConnorsRsi } from "../momentum/connors-rsi";
import { createDmi } from "../momentum/dmi";
import { createMacd } from "../momentum/macd";
import { createRoc } from "../momentum/roc";
import { createRsi } from "../momentum/rsi";
import { createStochRsi } from "../momentum/stoch-rsi";
import { createStochastics } from "../momentum/stochastics";
import type { TrixValue as IncrementalTrixValue } from "../momentum/trix";
import { createTrix } from "../momentum/trix";
import type { VortexValue as IncrementalVortexValue } from "../momentum/vortex";
import { createVortex } from "../momentum/vortex";
import { createWilliamsR } from "../momentum/williams-r";
import { createEma } from "../moving-average/ema";
import type { EmaRibbonValue as IncrementalEmaRibbonValue } from "../moving-average/ema-ribbon";
import { createEmaRibbon } from "../moving-average/ema-ribbon";
import { createHma } from "../moving-average/hma";
import { createKama } from "../moving-average/kama";
import { createMcGinleyDynamic } from "../moving-average/mcginley-dynamic";
import { createSma } from "../moving-average/sma";
import { createVwma } from "../moving-average/vwma";
import { createWma } from "../moving-average/wma";
import { createIchimoku } from "../trend/ichimoku";
import { createParabolicSar } from "../trend/parabolic-sar";
import { createSupertrend } from "../trend/supertrend";
import { createAtr } from "../volatility/atr";
import { createBollingerBands } from "../volatility/bollinger-bands";
import { createChandelierExit } from "../volatility/chandelier-exit";
import { createChoppinessIndex } from "../volatility/choppiness-index";
import { createDonchianChannel } from "../volatility/donchian-channel";
import { createKeltnerChannel } from "../volatility/keltner-channel";
import type { RegimeValue } from "../volatility/regime";
import { createRegime } from "../volatility/regime";
import { createAdl } from "../volume/adl";
import { createCmf } from "../volume/cmf";
import { createElderForceIndex } from "../volume/elder-force-index";
import { createMfi } from "../volume/mfi";
import { createObv } from "../volume/obv";
import { createTwap } from "../volume/twap";
import { createVolumeAnomaly } from "../volume/volume-anomaly";
import { createVolumeTrend } from "../volume/volume-trend";
import { createVwap } from "../volume/vwap";

/**
 * Generate test candles with realistic-looking data
 */
function generateCandles(count: number): NormalizedCandle[] {
  const candles: NormalizedCandle[] = [];
  const MS_PER_DAY = 86400000;
  let baseTime = new Date("2020-01-01").getTime();
  let price = 100;

  // Use seeded pseudo-random for reproducibility
  let seed = 42;
  function random(): number {
    seed = (seed * 16807 + 0) % 2147483647;
    return seed / 2147483647;
  }

  for (let i = 0; i < count; i++) {
    const change = (random() - 0.5) * 4; // ±2% daily moves
    const open = price;
    const close = price * (1 + change / 100);
    const high = Math.max(open, close) * (1 + random() * 0.01);
    const low = Math.min(open, close) * (1 - random() * 0.01);
    const volume = Math.floor(100000 + random() * 900000);

    candles.push({
      time: baseTime,
      open: Math.round(open * 10000) / 10000,
      high: Math.round(high * 10000) / 10000,
      low: Math.round(low * 10000) / 10000,
      close: Math.round(close * 10000) / 10000,
      volume,
    });

    price = close;
    baseTime += MS_PER_DAY;
  }

  return candles;
}

const candles = generateCandles(200);

/**
 * Helper to compare batch and incremental outputs with tolerance
 */
function assertConsistency(
  batchResult: { time: number; value: number | null }[],
  incrementalResult: { time: number; value: number | null }[],
  tolerance = 1e-10,
) {
  expect(incrementalResult.length).toBe(batchResult.length);

  for (let i = 0; i < batchResult.length; i++) {
    expect(incrementalResult[i].time).toBe(batchResult[i].time);

    const bv = batchResult[i].value;
    const iv = incrementalResult[i].value;

    if (bv === null) {
      expect(iv).toBeNull();
    } else {
      expect(iv).not.toBeNull();
      expect(Math.abs(iv! - bv)).toBeLessThan(tolerance);
    }
  }
}

/**
 * Compare a single nullable numeric field: both null, or both close.
 */
function expectNullableClose(incremental: number | null, batch: number | null, tolerance = 1e-8) {
  if (batch === null) {
    expect(incremental).toBeNull();
  } else {
    expect(incremental).not.toBeNull();
    expect(Math.abs(incremental! - batch)).toBeLessThan(tolerance);
  }
}

describe("SMA consistency", () => {
  it.each([5, 10, 20, 50])("period=%i matches batch", (period) => {
    const batch = sma(candles, { period });
    const incremental = processAll(createSma({ period }), candles);
    assertConsistency(batch, incremental);
  });

  it("works with different price sources", () => {
    for (const source of ["open", "high", "low", "close", "hl2"] as const) {
      const batch = sma(candles, { period: 10, source });
      const incremental = processAll(createSma({ period: 10, source }), candles);
      assertConsistency(batch, incremental);
    }
  });
});

describe("EMA consistency", () => {
  it.each([5, 10, 20, 50])("period=%i matches batch", (period) => {
    const batch = ema(candles, { period });
    const incremental = processAll(createEma({ period }), candles);
    assertConsistency(batch, incremental);
  });

  it("works with different price sources", () => {
    for (const source of ["open", "high", "close"] as const) {
      const batch = ema(candles, { period: 12, source });
      const incremental = processAll(createEma({ period: 12, source }), candles);
      assertConsistency(batch, incremental);
    }
  });
});

describe("WMA consistency", () => {
  it.each([5, 10, 20])("period=%i matches batch", (period) => {
    const batch = wma(candles, { period });
    const incremental = processAll(createWma({ period }), candles);
    assertConsistency(batch, incremental, 1e-8);
  });
});

describe("OBV consistency", () => {
  it("matches batch", () => {
    const batch = obv(candles);
    const incremental = processAll(createObv(), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);
      expect(incremental[i].value).toBe(batch[i].value);
    }
  });
});

// ==========================================
// Tier 2: RSI, ATR, Bollinger Bands, MACD, CMF
// ==========================================

describe("RSI consistency", () => {
  it.each([7, 14, 21])("period=%i matches batch", (period) => {
    const batch = rsi(candles, { period });
    const incremental = processAll(createRsi({ period }), candles);
    assertConsistency(batch, incremental, 1e-8);
  });
});

describe("ATR consistency", () => {
  it.each([7, 14, 21])("period=%i matches batch", (period) => {
    const batch = atr(candles, { period });
    const incremental = processAll(createAtr({ period }), candles);
    assertConsistency(batch, incremental, 1e-8);
  });
});

describe("Bollinger Bands consistency", () => {
  it.each([10, 20])("period=%i matches batch", (period) => {
    const batch = bollingerBands(candles, { period, stdDev: 2 });
    const incremental = processAll(createBollingerBands({ period, stdDev: 2 }), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as BollingerBandsValue;
      const iv = incremental[i].value as BollingerBandsValue;

      if (bv.middle === null) {
        expect(iv.middle).toBeNull();
      } else {
        expect(iv.middle).not.toBeNull();
        expect(Math.abs(iv.middle! - bv.middle)).toBeLessThan(1e-8);
        expect(Math.abs(iv.upper! - bv.upper!)).toBeLessThan(1e-8);
        expect(Math.abs(iv.lower! - bv.lower!)).toBeLessThan(1e-8);
        expect(Math.abs(iv.percentB! - bv.percentB!)).toBeLessThan(1e-6);
        expect(Math.abs(iv.bandwidth! - bv.bandwidth!)).toBeLessThan(1e-8);
      }
    }
  });
});

describe("MACD consistency", () => {
  it("default params match batch", () => {
    const batch = macd(candles);
    const incremental = processAll(createMacd(), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as MacdValue;
      const iv = incremental[i].value as MacdValue;

      if (bv.macd === null) {
        expect(iv.macd).toBeNull();
      } else {
        expect(iv.macd).not.toBeNull();
        expect(Math.abs(iv.macd! - bv.macd)).toBeLessThan(1e-8);
      }

      if (bv.signal === null) {
        expect(iv.signal).toBeNull();
      } else {
        expect(iv.signal).not.toBeNull();
        expect(Math.abs(iv.signal! - bv.signal)).toBeLessThan(1e-8);
      }

      if (bv.histogram === null) {
        expect(iv.histogram).toBeNull();
      } else {
        expect(iv.histogram).not.toBeNull();
        expect(Math.abs(iv.histogram! - bv.histogram)).toBeLessThan(1e-8);
      }
    }
  });
});

describe("CMF consistency", () => {
  it.each([10, 20])("period=%i matches batch", (period) => {
    const batch = cmf(candles, { period });
    const incremental = processAll(createCmf({ period }), candles);
    assertConsistency(batch, incremental, 1e-8);
  });
});

// ==========================================
// Tier 3: Stochastics, DMI, Supertrend, Parabolic SAR
// ==========================================

describe("Stochastics consistency", () => {
  it("default params match batch", () => {
    const batch = stochastics(candles);
    const incremental = processAll(createStochastics(), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as StochasticsValue;
      const iv = incremental[i].value as StochasticsValue;

      if (bv.k === null) {
        expect(iv.k).toBeNull();
      } else {
        expect(iv.k).not.toBeNull();
        expect(Math.abs(iv.k! - bv.k)).toBeLessThan(1e-8);
      }

      if (bv.d === null) {
        expect(iv.d).toBeNull();
      } else {
        expect(iv.d).not.toBeNull();
        expect(Math.abs(iv.d! - bv.d)).toBeLessThan(1e-8);
      }
    }
  });

  it("custom params match batch", () => {
    const opts = { kPeriod: 9, dPeriod: 3, slowing: 3 };
    const batch = stochastics(candles, opts);
    const incremental = processAll(createStochastics(opts), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      const bv = batch[i].value as StochasticsValue;
      const iv = incremental[i].value as StochasticsValue;

      if (bv.k === null) {
        expect(iv.k).toBeNull();
      } else {
        expect(iv.k).not.toBeNull();
        expect(Math.abs(iv.k! - bv.k)).toBeLessThan(1e-8);
      }

      if (bv.d === null) {
        expect(iv.d).toBeNull();
      } else {
        expect(iv.d).not.toBeNull();
        expect(Math.abs(iv.d! - bv.d)).toBeLessThan(1e-8);
      }
    }
  });
});

describe("Supertrend consistency", () => {
  it.each([
    { period: 10, multiplier: 3 },
    { period: 7, multiplier: 2 },
  ])("period=$period multiplier=$multiplier matches batch", (opts) => {
    const batch = supertrend(candles, opts);
    const incremental = processAll(createSupertrend(opts), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as SupertrendValue;
      const iv = incremental[i].value as SupertrendValue;

      if (bv.supertrend === null) {
        expect(iv.supertrend).toBeNull();
      } else {
        expect(iv.supertrend).not.toBeNull();
        expect(Math.abs(iv.supertrend! - bv.supertrend)).toBeLessThan(1e-8);
      }

      expect(iv.direction).toBe(bv.direction);
    }
  });
});

describe("Parabolic SAR consistency", () => {
  it("default params match batch", () => {
    const batch = parabolicSar(candles);
    const incremental = processAll(createParabolicSar(), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as ParabolicSarValue;
      const iv = incremental[i].value as ParabolicSarValue;

      if (bv.sar === null) {
        expect(iv.sar).toBeNull();
      } else {
        expect(iv.sar).not.toBeNull();
        expect(Math.abs(iv.sar! - bv.sar)).toBeLessThan(1e-8);
      }

      expect(iv.direction).toBe(bv.direction);
      expect(iv.isReversal).toBe(bv.isReversal);
    }
  });

  it("custom params match batch", () => {
    const opts = { step: 0.01, max: 0.1 };
    const batch = parabolicSar(candles, opts);
    const incremental = processAll(createParabolicSar(opts), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      const bv = batch[i].value as ParabolicSarValue;
      const iv = incremental[i].value as ParabolicSarValue;

      if (bv.sar === null) {
        expect(iv.sar).toBeNull();
      } else {
        expect(iv.sar).not.toBeNull();
        expect(Math.abs(iv.sar! - bv.sar)).toBeLessThan(1e-8);
      }

      expect(iv.direction).toBe(bv.direction);
      expect(iv.isReversal).toBe(bv.isReversal);
    }
  });
});

describe("DMI consistency", () => {
  it("default params match batch", () => {
    const batch = dmi(candles);
    const incremental = processAll(createDmi(), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as DmiValue;
      const iv = incremental[i].value as DmiValue;

      if (bv.plusDi === null) {
        expect(iv.plusDi).toBeNull();
      } else {
        expect(iv.plusDi).not.toBeNull();
        expect(Math.abs(iv.plusDi! - bv.plusDi)).toBeLessThan(1e-8);
      }

      if (bv.minusDi === null) {
        expect(iv.minusDi).toBeNull();
      } else {
        expect(iv.minusDi).not.toBeNull();
        expect(Math.abs(iv.minusDi! - bv.minusDi)).toBeLessThan(1e-8);
      }

      if (bv.adx === null) {
        expect(iv.adx).toBeNull();
      } else {
        expect(iv.adx).not.toBeNull();
        expect(Math.abs(iv.adx! - bv.adx)).toBeLessThan(1e-8);
      }
    }
  });

  it.each([
    { period: 7, adxPeriod: 7 },
    { period: 21, adxPeriod: 14 },
  ])("period=$period adxPeriod=$adxPeriod matches batch", (opts) => {
    const batch = dmi(candles, opts);
    const incremental = processAll(createDmi(opts), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      const bv = batch[i].value as DmiValue;
      const iv = incremental[i].value as DmiValue;

      if (bv.plusDi === null) {
        expect(iv.plusDi).toBeNull();
      } else {
        expect(iv.plusDi).not.toBeNull();
        expect(Math.abs(iv.plusDi! - bv.plusDi)).toBeLessThan(1e-8);
      }

      if (bv.minusDi === null) {
        expect(iv.minusDi).toBeNull();
      } else {
        expect(iv.minusDi).not.toBeNull();
        expect(Math.abs(iv.minusDi! - bv.minusDi)).toBeLessThan(1e-8);
      }

      if (bv.adx === null) {
        expect(iv.adx).toBeNull();
      } else {
        expect(iv.adx).not.toBeNull();
        expect(Math.abs(iv.adx! - bv.adx)).toBeLessThan(1e-8);
      }
    }
  });
});

describe("ROC consistency", () => {
  it.each([5, 12, 20])("period=%i matches batch", (period) => {
    const batch = roc(candles, { period });
    const incremental = processAll(createRoc({ period }), candles);
    assertConsistency(batch, incremental);
  });

  it("works with different price sources", () => {
    for (const source of ["open", "high", "low", "close"] as const) {
      const batch = roc(candles, { period: 12, source });
      const incremental = processAll(createRoc({ period: 12, source }), candles);
      assertConsistency(batch, incremental);
    }
  });
});

describe("Williams %R consistency", () => {
  it.each([7, 14, 21])("period=%i matches batch", (period) => {
    const batch = williamsR(candles, { period });
    const incremental = processAll(createWilliamsR({ period }), candles);
    assertConsistency(batch, incremental);
  });
});

describe("CCI consistency", () => {
  it.each([14, 20, 50])("period=%i matches batch", (period) => {
    const batch = cci(candles, { period });
    const incremental = processAll(createCci({ period }), candles);
    assertConsistency(batch, incremental);
  });

  it("custom constant matches batch", () => {
    const batch = cci(candles, { period: 20, constant: 0.02 });
    const incremental = processAll(createCci({ period: 20, constant: 0.02 }), candles);
    assertConsistency(batch, incremental);
  });
});

describe("StochRSI consistency", () => {
  it("default params match batch", () => {
    const batch = stochRsi(candles);
    const incremental = processAll(createStochRsi(), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as StochRsiValue;
      const iv = incremental[i].value as StochRsiValue;

      if (bv.stochRsi === null) {
        expect(iv.stochRsi).toBeNull();
      } else {
        expect(iv.stochRsi).not.toBeNull();
        expect(Math.abs(iv.stochRsi! - bv.stochRsi)).toBeLessThan(1e-8);
      }

      if (bv.k === null) {
        expect(iv.k).toBeNull();
      } else {
        expect(iv.k).not.toBeNull();
        expect(Math.abs(iv.k! - bv.k)).toBeLessThan(1e-8);
      }

      if (bv.d === null) {
        expect(iv.d).toBeNull();
      } else {
        expect(iv.d).not.toBeNull();
        expect(Math.abs(iv.d! - bv.d)).toBeLessThan(1e-8);
      }
    }
  });

  it("custom params match batch", () => {
    const opts = { rsiPeriod: 7, stochPeriod: 7, kPeriod: 3, dPeriod: 3 };
    const batch = stochRsi(candles, opts);
    const incremental = processAll(createStochRsi(opts), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      const bv = batch[i].value as StochRsiValue;
      const iv = incremental[i].value as StochRsiValue;

      if (bv.k === null) {
        expect(iv.k).toBeNull();
      } else {
        expect(iv.k).not.toBeNull();
        expect(Math.abs(iv.k! - bv.k)).toBeLessThan(1e-8);
      }

      if (bv.d === null) {
        expect(iv.d).toBeNull();
      } else {
        expect(iv.d).not.toBeNull();
        expect(Math.abs(iv.d! - bv.d)).toBeLessThan(1e-8);
      }
    }
  });
});

describe("MFI consistency", () => {
  it.each([7, 14, 20])("period=%i matches batch", (period) => {
    const batch = mfi(candles, { period });
    const incremental = processAll(createMfi({ period }), candles);
    assertConsistency(batch, incremental);
  });
});

describe("Donchian Channel consistency", () => {
  it.each([10, 20, 50])("period=%i matches batch", (period) => {
    const batch = donchianChannel(candles, { period });
    const incremental = processAll(createDonchianChannel({ period }), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as DonchianValue;
      const iv = incremental[i].value as DonchianValue;

      if (bv.upper === null) {
        expect(iv.upper).toBeNull();
      } else {
        expect(iv.upper).not.toBeNull();
        expect(Math.abs(iv.upper! - bv.upper)).toBeLessThan(1e-10);
      }

      if (bv.middle === null) {
        expect(iv.middle).toBeNull();
      } else {
        expect(iv.middle).not.toBeNull();
        expect(Math.abs(iv.middle! - bv.middle)).toBeLessThan(1e-10);
      }

      if (bv.lower === null) {
        expect(iv.lower).toBeNull();
      } else {
        expect(iv.lower).not.toBeNull();
        expect(Math.abs(iv.lower! - bv.lower)).toBeLessThan(1e-10);
      }
    }
  });
});

describe("Keltner Channel consistency", () => {
  it("default params match batch", () => {
    const batch = keltnerChannel(candles);
    const incremental = processAll(createKeltnerChannel(), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as KeltnerChannelValue;
      const iv = incremental[i].value as KeltnerChannelValue;

      if (bv.upper === null) {
        expect(iv.upper).toBeNull();
      } else {
        expect(iv.upper).not.toBeNull();
        expect(Math.abs(iv.upper! - bv.upper)).toBeLessThan(1e-8);
      }

      if (bv.middle === null) {
        expect(iv.middle).toBeNull();
      } else {
        expect(iv.middle).not.toBeNull();
        expect(Math.abs(iv.middle! - bv.middle)).toBeLessThan(1e-8);
      }

      if (bv.lower === null) {
        expect(iv.lower).toBeNull();
      } else {
        expect(iv.lower).not.toBeNull();
        expect(Math.abs(iv.lower! - bv.lower)).toBeLessThan(1e-8);
      }
    }
  });

  it("custom params match batch", () => {
    const opts = { emaPeriod: 10, atrPeriod: 10, multiplier: 1.5 };
    const batch = keltnerChannel(candles, opts);
    const incremental = processAll(createKeltnerChannel(opts), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      const bv = batch[i].value as KeltnerChannelValue;
      const iv = incremental[i].value as KeltnerChannelValue;

      if (bv.middle === null) {
        expect(iv.middle).toBeNull();
      } else {
        expect(iv.middle).not.toBeNull();
        expect(Math.abs(iv.middle! - bv.middle)).toBeLessThan(1e-8);
      }
    }
  });
});

describe("Ichimoku consistency", () => {
  it("tenkan and kijun match batch", () => {
    const batch = ichimoku(candles);
    const incremental = processAll(createIchimoku(), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as IchimokuValue;
      const iv = incremental[i].value as IchimokuValue;

      // Tenkan
      if (bv.tenkan === null) {
        expect(iv.tenkan).toBeNull();
      } else {
        expect(iv.tenkan).not.toBeNull();
        expect(Math.abs(iv.tenkan! - bv.tenkan)).toBeLessThan(1e-10);
      }

      // Kijun
      if (bv.kijun === null) {
        expect(iv.kijun).toBeNull();
      } else {
        expect(iv.kijun).not.toBeNull();
        expect(Math.abs(iv.kijun! - bv.kijun)).toBeLessThan(1e-10);
      }

      // Senkou A
      if (bv.senkouA === null) {
        expect(iv.senkouA).toBeNull();
      } else {
        expect(iv.senkouA).not.toBeNull();
        expect(Math.abs(iv.senkouA! - bv.senkouA)).toBeLessThan(1e-10);
      }

      // Senkou B
      if (bv.senkouB === null) {
        expect(iv.senkouB).toBeNull();
      } else {
        expect(iv.senkouB).not.toBeNull();
        expect(Math.abs(iv.senkouB! - bv.senkouB)).toBeLessThan(1e-10);
      }

      // Chikou: batch can have non-null (uses future data), incremental always null
      // Only check that batch chikou at positions near end are null
      // (both batch and incremental should match for positions where batch is also null)
    }
  });

  it("future() matches the batch cloud ahead of the last candle", () => {
    for (const opts of [
      {},
      { tenkanPeriod: 7, kijunPeriod: 22, senkouBPeriod: 44, displacement: 22 },
    ]) {
      const inc = createIchimoku(opts);
      expect(inc.future()).toEqual([]);
      for (const [i, candle] of candles.entries()) {
        inc.next(candle);
        // Spot-check a few lengths, warm-up included
        if (i === 30 || i === 60 || i === candles.length - 1) {
          expect(inc.future()).toEqual(ichimoku(candles.slice(0, i + 1), opts).future);
        }
      }
      // peek() leaves the cloud ahead as it was
      const before = inc.future();
      inc.peek({
        ...candles[candles.length - 1],
        time: candles[candles.length - 1].time + 1,
        high: 1e6,
      });
      expect(inc.future()).toEqual(before);
    }
  });

  it("future(candle) matches the batch cloud with a bar still forming", () => {
    for (const opts of [
      {},
      { tenkanPeriod: 7, kijunPeriod: 22, senkouBPeriod: 44, displacement: 22 },
    ]) {
      const n = candles.length - 1;
      const inc = createIchimoku(opts);
      for (const candle of candles.slice(0, n)) inc.next(candle);
      const before = inc.future();
      // The last bar while it forms: a high it may not keep
      const forming = { ...candles[n], high: candles[n].high + 50 };

      expect(inc.future(forming)).toEqual(ichimoku([...candles.slice(0, n), forming], opts).future);
      // The state is unchanged
      expect(inc.future()).toEqual(before);
      inc.next(candles[n]);
      expect(inc.future()).toEqual(ichimoku(candles, opts).future);
    }
  });

  it("custom params match batch for tenkan/kijun/senkou", () => {
    const opts = { tenkanPeriod: 7, kijunPeriod: 22, senkouBPeriod: 44, displacement: 22 };
    const batch = ichimoku(candles, opts);
    const incremental = processAll(createIchimoku(opts), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      const bv = batch[i].value as IchimokuValue;
      const iv = incremental[i].value as IchimokuValue;

      if (bv.tenkan === null) {
        expect(iv.tenkan).toBeNull();
      } else {
        expect(iv.tenkan).not.toBeNull();
        expect(Math.abs(iv.tenkan! - bv.tenkan)).toBeLessThan(1e-10);
      }

      if (bv.senkouA === null) {
        expect(iv.senkouA).toBeNull();
      } else {
        expect(iv.senkouA).not.toBeNull();
        expect(Math.abs(iv.senkouA! - bv.senkouA)).toBeLessThan(1e-10);
      }
    }
  });
});

// ==========================================
// VWAP & Regime consistency
// ==========================================

describe("VWAP consistency", () => {
  it("session-based VWAP matches batch", () => {
    const batch = vwap(candles);
    const incremental = processAll(createVwap(), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as VwapValue;
      const iv = incremental[i].value as { vwap: number | null };

      if (bv.vwap === null) {
        expect(iv.vwap).toBeNull();
      } else {
        expect(iv.vwap).not.toBeNull();
        expect(Math.abs(iv.vwap! - bv.vwap)).toBeLessThan(1e-10);
      }
    }
  });
});

// ==========================================
// VWMA, ADL, TWAP consistency
// ==========================================

describe("VWMA consistency", () => {
  it.each([5, 10, 20])("period=%i matches batch", (period) => {
    const batch = vwma(candles, { period });
    const incremental = processAll(createVwma({ period }), candles);
    assertConsistency(batch, incremental);
  });

  it("works with different price sources", () => {
    for (const source of ["open", "high", "low", "close", "hl2"] as const) {
      const batch = vwma(candles, { period: 10, source });
      const incremental = processAll(createVwma({ period: 10, source }), candles);
      assertConsistency(batch, incremental);
    }
  });
});

describe("ADL consistency", () => {
  it("matches batch", () => {
    const batch = adl(candles);
    const incremental = processAll(createAdl(), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);
      expect(Math.abs(incremental[i].value - batch[i].value)).toBeLessThan(1e-8);
    }
  });
});

describe("TWAP consistency", () => {
  it("session-based matches batch", () => {
    const batch = twap(candles);
    const incremental = processAll(createTwap(), candles);
    assertConsistency(batch, incremental);
  });

  it("candle-count reset matches batch", () => {
    const batch = twap(candles, { sessionResetPeriod: 20 });
    const incremental = processAll(createTwap({ sessionResetPeriod: 20 }), candles);
    assertConsistency(batch, incremental);
  });
});

// ==========================================
// Elder Force Index, TRIX, Volume Anomaly, Chandelier Exit
// ==========================================

describe("Elder Force Index consistency", () => {
  it.each([
    { shortPeriod: 2, longPeriod: 13 }, // Elder canonical default
    { shortPeriod: 5, longPeriod: 20 },
    { shortPeriod: 1, longPeriod: 7 },
  ])("shortPeriod=$shortPeriod longPeriod=$longPeriod matches batch", (opts) => {
    const batch = elderForceIndex(candles, opts);
    const incremental = processAll(createElderForceIndex(opts), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);
      const bv = batch[i].value;
      const iv = incremental[i].value;

      if (bv.short === null) {
        expect(iv.short).toBeNull();
      } else {
        expect(iv.short).not.toBeNull();
        expect(Math.abs((iv.short as number) - bv.short)).toBeLessThan(1e-8);
      }
      if (bv.long === null) {
        expect(iv.long).toBeNull();
      } else {
        expect(iv.long).not.toBeNull();
        expect(Math.abs((iv.long as number) - bv.long)).toBeLessThan(1e-8);
      }
    }
  });
});

describe("TRIX consistency", () => {
  it("default params match batch", () => {
    const batch = trix(candles);
    const incremental = processAll(createTrix(), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as TrixValue;
      const iv = incremental[i].value as IncrementalTrixValue;

      if (bv.trix === null) {
        expect(iv.trix).toBeNull();
      } else {
        expect(iv.trix).not.toBeNull();
        expect(Math.abs(iv.trix! - bv.trix)).toBeLessThan(1e-8);
      }

      if (bv.signal === null) {
        expect(iv.signal).toBeNull();
      } else {
        expect(iv.signal).not.toBeNull();
        expect(Math.abs(iv.signal! - bv.signal)).toBeLessThan(1e-8);
      }
    }
  });

  it("custom params match batch", () => {
    const opts = { period: 10, signalPeriod: 5 };
    const batch = trix(candles, opts);
    const incremental = processAll(createTrix(opts), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      const bv = batch[i].value as TrixValue;
      const iv = incremental[i].value as IncrementalTrixValue;

      if (bv.trix === null) {
        expect(iv.trix).toBeNull();
      } else {
        expect(iv.trix).not.toBeNull();
        expect(Math.abs(iv.trix! - bv.trix)).toBeLessThan(1e-8);
      }

      if (bv.signal === null) {
        expect(iv.signal).toBeNull();
      } else {
        expect(iv.signal).not.toBeNull();
        expect(Math.abs(iv.signal! - bv.signal)).toBeLessThan(1e-8);
      }
    }
  });
});

describe("Volume Anomaly consistency", () => {
  it.each([10, 20])("period=%i matches batch", (period) => {
    const batch = volumeAnomaly(candles, { period });
    const incremental = processAll(createVolumeAnomaly({ period }), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as VolumeAnomalyValue;
      const iv = incremental[i].value as VolumeAnomalyValue;

      expect(iv.volume).toBe(bv.volume);
      expect(Math.abs(iv.avgVolume - bv.avgVolume)).toBeLessThan(1e-6);
      expect(Math.abs(iv.ratio - bv.ratio)).toBeLessThan(1e-6);
      expect(iv.isAnomaly).toBe(bv.isAnomaly);
      expect(iv.level).toBe(bv.level);

      if (bv.zScore === null) {
        expect(iv.zScore).toBeNull();
      } else {
        expect(iv.zScore).not.toBeNull();
        expect(Math.abs(iv.zScore! - bv.zScore)).toBeLessThan(1e-6);
      }
    }
  });
});

// ==========================================
// KAMA, HMA, McGinley Dynamic, Aroon
// ==========================================

describe("KAMA consistency", () => {
  it("default params match batch", () => {
    const batch = kama(candles);
    const incremental = processAll(createKama(), candles);
    assertConsistency(batch, incremental, 1e-8);
  });

  it("custom params match batch", () => {
    const opts = { period: 20, fastPeriod: 2, slowPeriod: 30 };
    const batch = kama(candles, opts);
    const incremental = processAll(createKama(opts), candles);
    assertConsistency(batch, incremental, 1e-8);
  });
});

describe("HMA consistency", () => {
  it.each([9, 14, 20])("period=%i matches batch", (period) => {
    const batch = hma(candles, { period });
    const incremental = processAll(createHma({ period }), candles);
    assertConsistency(batch, incremental, 1e-6);
  });
});

describe("McGinley Dynamic consistency", () => {
  it("default params match batch", () => {
    const batch = mcginleyDynamic(candles);
    const incremental = processAll(createMcGinleyDynamic(), candles);
    assertConsistency(batch, incremental, 1e-8);
  });

  it("custom params match batch", () => {
    const opts = { period: 20, k: 0.6 };
    const batch = mcginleyDynamic(candles, opts);
    const incremental = processAll(createMcGinleyDynamic(opts), candles);
    assertConsistency(batch, incremental, 1e-8);
  });
});

describe("Aroon consistency", () => {
  it.each([14, 25])("period=%i matches batch", (period) => {
    const batch = aroon(candles, { period });
    const incremental = processAll(createAroon({ period }), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as AroonValue;
      const iv = incremental[i].value as IncrementalAroonValue;

      if (bv.up === null) {
        expect(iv.up).toBeNull();
      } else {
        expect(iv.up).not.toBeNull();
        expect(Math.abs(iv.up! - bv.up)).toBeLessThan(1e-10);
      }

      if (bv.down === null) {
        expect(iv.down).toBeNull();
      } else {
        expect(iv.down).not.toBeNull();
        expect(Math.abs(iv.down! - bv.down)).toBeLessThan(1e-10);
      }

      if (bv.oscillator === null) {
        expect(iv.oscillator).toBeNull();
      } else {
        expect(iv.oscillator).not.toBeNull();
        expect(Math.abs(iv.oscillator! - bv.oscillator)).toBeLessThan(1e-10);
      }
    }
  });
});

describe("Chandelier Exit consistency", () => {
  it("default params match batch", () => {
    const batch = chandelierExit(candles);
    const incremental = processAll(createChandelierExit(), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as ChandelierExitValue;
      const iv = incremental[i].value as ChandelierExitValue;

      if (bv.longExit === null) {
        expect(iv.longExit).toBeNull();
      } else {
        expect(iv.longExit).not.toBeNull();
        expect(Math.abs(iv.longExit! - bv.longExit)).toBeLessThan(1e-8);
      }

      if (bv.shortExit === null) {
        expect(iv.shortExit).toBeNull();
      } else {
        expect(iv.shortExit).not.toBeNull();
        expect(Math.abs(iv.shortExit! - bv.shortExit)).toBeLessThan(1e-8);
      }

      expectNullableClose(iv.highestHigh, bv.highestHigh);
      expectNullableClose(iv.lowestLow, bv.lowestLow);
      expectNullableClose(iv.atr, bv.atr);
      expect(iv.direction).toBe(bv.direction);
      expect(iv.isCrossover).toBe(bv.isCrossover);
    }
  });

  it("custom params match batch", () => {
    const opts = { period: 14, multiplier: 2.5 };
    const batch = chandelierExit(candles, opts);
    const incremental = processAll(createChandelierExit(opts), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      const bv = batch[i].value as ChandelierExitValue;
      const iv = incremental[i].value as ChandelierExitValue;

      if (bv.longExit === null) {
        expect(iv.longExit).toBeNull();
      } else {
        expect(iv.longExit).not.toBeNull();
        expect(Math.abs(iv.longExit! - bv.longExit)).toBeLessThan(1e-8);
      }

      expectNullableClose(iv.highestHigh, bv.highestHigh);
      expectNullableClose(iv.lowestLow, bv.lowestLow);
      expect(iv.direction).toBe(bv.direction);
      expect(iv.isCrossover).toBe(bv.isCrossover);
    }
  });
});

describe("Volume Trend consistency", () => {
  function expectVolumeTrendMatch(opts?: Parameters<typeof createVolumeTrend>[0]) {
    const batch = volumeTrend(candles, opts);
    const incremental = processAll(createVolumeTrend(opts), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as VolumeTrendValue;
      const iv = incremental[i].value as VolumeTrendValue;

      // priceTrend / volumeTrend must agree on every bar — including
      // bars where priceTrend is neutral but volume is still trending.
      expect(iv.priceTrend).toBe(bv.priceTrend);
      expect(iv.volumeTrend).toBe(bv.volumeTrend);
      expect(iv.isConfirmed).toBe(bv.isConfirmed);
      expect(iv.hasDivergence).toBe(bv.hasDivergence);
      expect(iv.confidence).toBe(bv.confidence);
    }
  }

  it("default params match batch", () => {
    expectVolumeTrendMatch();
  });

  it("custom params match batch", () => {
    expectVolumeTrendMatch({ pricePeriod: 8, volumePeriod: 12, maPeriod: 15 });
  });
});

// ==========================================
// Connors RSI, EMA Ribbon, Choppiness Index, Vortex
// ==========================================

describe("Connors RSI consistency", () => {
  it("default params match batch", () => {
    const batch = connorsRsi(candles);
    const incremental = processAll(createConnorsRsi(), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as ConnorsRsiValue;
      const iv = incremental[i].value as IncrementalConnorsRsiValue;

      if (bv.crsi === null) {
        expect(iv.crsi).toBeNull();
      } else {
        expect(iv.crsi).not.toBeNull();
        expect(Math.abs(iv.crsi! - bv.crsi)).toBeLessThan(1e-6);
      }

      if (bv.rsi === null) {
        expect(iv.rsi).toBeNull();
      } else {
        expect(iv.rsi).not.toBeNull();
        expect(Math.abs(iv.rsi! - bv.rsi)).toBeLessThan(1e-8);
      }

      if (bv.streakRsi === null) {
        expect(iv.streakRsi).toBeNull();
      } else {
        expect(iv.streakRsi).not.toBeNull();
        expect(Math.abs(iv.streakRsi! - bv.streakRsi)).toBeLessThan(1e-8);
      }

      if (bv.rocPercentile === null) {
        expect(iv.rocPercentile).toBeNull();
      } else if (iv.rocPercentile !== null) {
        expect(Math.abs(iv.rocPercentile - bv.rocPercentile)).toBeLessThan(1e-6);
      }
    }
  });
});

describe("EMA Ribbon consistency", () => {
  it("default params match batch", () => {
    const batch = emaRibbon(candles);
    const incremental = processAll(createEmaRibbon(), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as EmaRibbonValue;
      const iv = incremental[i].value as IncrementalEmaRibbonValue;

      expect(iv.values.length).toBe(bv.values.length);
      for (let j = 0; j < bv.values.length; j++) {
        if (bv.values[j] === null) {
          expect(iv.values[j]).toBeNull();
        } else {
          expect(iv.values[j]).not.toBeNull();
          expect(Math.abs(iv.values[j]! - bv.values[j]!)).toBeLessThan(1e-8);
        }
      }

      expect(iv.bullish).toBe(bv.bullish);
      expect(iv.expanding).toBe(bv.expanding);
    }
  });
});

describe("Choppiness Index consistency", () => {
  it.each([7, 14, 20])("period=%i matches batch", (period) => {
    const batch = choppinessIndex(candles, { period });
    const incremental = processAll(createChoppinessIndex({ period }), candles);
    assertConsistency(batch, incremental, 1e-8);
  });
});

describe("Vortex consistency", () => {
  it.each([7, 14, 21])("period=%i matches batch", (period) => {
    const batch = vortex(candles, { period });
    const incremental = processAll(createVortex({ period }), candles);

    expect(incremental.length).toBe(batch.length);
    for (let i = 0; i < batch.length; i++) {
      expect(incremental[i].time).toBe(batch[i].time);

      const bv = batch[i].value as VortexValue;
      const iv = incremental[i].value as IncrementalVortexValue;

      if (bv.viPlus === null) {
        expect(iv.viPlus).toBeNull();
      } else {
        expect(iv.viPlus).not.toBeNull();
        expect(Math.abs(iv.viPlus! - bv.viPlus)).toBeLessThan(1e-8);
      }

      if (bv.viMinus === null) {
        expect(iv.viMinus).toBeNull();
      } else {
        expect(iv.viMinus).not.toBeNull();
        expect(Math.abs(iv.viMinus! - bv.viMinus)).toBeLessThan(1e-8);
      }
    }
  });
});

describe("Regime consistency", () => {
  it("processAll produces valid output with correct warm-up", () => {
    const incremental = processAll(createRegime({ lookback: 50 }), candles);

    expect(incremental.length).toBe(candles.length);

    // After warm-up, values should be non-null
    let hasNonNull = false;
    for (const entry of incremental) {
      const v = entry.value as RegimeValue | null;
      if (v !== null) {
        hasNonNull = true;
        expect(["low", "normal", "high"]).toContain(v.volatility);
        expect(["bullish", "bearish", "sideways"]).toContain(v.trend);
        expect(v.trendStrength).toBeGreaterThanOrEqual(0);
        expect(v.trendStrength).toBeLessThanOrEqual(100);
      }
    }
    expect(hasNonNull).toBe(true);
  });

  it("custom params produce valid output", () => {
    const opts = { atrPeriod: 10, bbPeriod: 15, dmiPeriod: 10, lookback: 40 };
    const incremental = processAll(createRegime(opts), candles);

    expect(incremental.length).toBe(candles.length);

    const nonNullValues = incremental
      .map((e) => e.value as RegimeValue | null)
      .filter((v): v is RegimeValue => v !== null);

    expect(nonNullValues.length).toBeGreaterThan(0);
    for (const v of nonNullValues) {
      expect(["low", "normal", "high"]).toContain(v.volatility);
      expect(["bullish", "bearish", "sideways"]).toContain(v.trend);
    }
  });
});
