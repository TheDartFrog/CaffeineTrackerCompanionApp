import { describe, expect, it } from "vitest";
import {
  CAFE_DRINK_PRESETS,
  calculateCupVolumeMl,
  estimateCaffeineMg,
} from "../src/lib/arVolume";
import { computeActiveCaffeineCurve, computeSummaryStats, pickClosestYear } from "../src/lib/analytics";
import { nudgeDateTime, quantizeToFiveMinutes } from "../src/lib/time";
import { withLegacyXrBaseLayer } from "../src/lib/webxrCompat";
import type { DrinkEntry } from "../src/types";

describe("web core utilities", () => {
  it("quantizes times to nearest 5 minutes including midnight rollover", () => {
    expect(quantizeToFiveMinutes(new Date(2026, 11, 30, 14, 2, 0))).toEqual({
      date: "2026-12-30",
      time: "14:00",
    });
    expect(quantizeToFiveMinutes(new Date(2026, 11, 30, 14, 3, 0))).toEqual({
      date: "2026-12-30",
      time: "14:05",
    });
    expect(quantizeToFiveMinutes(new Date(2026, 11, 31, 23, 58, 0))).toEqual({
      date: "2027-01-01",
      time: "00:00",
    });
  });

  it("nudges date/time across midnight cleanly", () => {
    expect(nudgeDateTime("2026-12-31", "23:55", 10)).toEqual({
      date: "2027-01-01",
      time: "00:05",
    });
    expect(nudgeDateTime("2027-01-01", "00:00", -5)).toEqual({
      date: "2026-12-31",
      time: "23:55",
    });
  });

  it("calculates geometric frustum volume accurately with stem offset & wall thickness", () => {
    // Cylinder inner diameter = 8.0 cm (r = 4 cm), h = 10 cm => pi * 16 * 10 = 502.65 ml => rounds to 505 ml
    const vol = calculateCupVolumeMl({
      bottomOffsetCm: 6.0, // stem doesn't change liquid chamber volume
      bottomDiameterCm: 8.4,
      topDiameterCm: 8.4,
      liquidHeightCm: 10.0,
      wallThicknessMm: 2,
      iceFactor: 1.0,
    });
    expect(vol).toBe(505);

    const iced = calculateCupVolumeMl({
      bottomOffsetCm: 6.0,
      bottomDiameterCm: 8.4,
      topDiameterCm: 8.4,
      liquidHeightCm: 10.0,
      wallThicknessMm: 2,
      iceFactor: 0.7,
    });
    expect(iced).toBe(350);

    const latte = CAFE_DRINK_PRESETS.find((p) => p.id === "latte")!;
    expect(estimateCaffeineMg(350, latte)).toBe(136);
  });

  it("computes summary stats and 5h half-life decay curve", () => {
    const entries: DrinkEntry[] = [
      {
        id: "2026-sheet:6",
        sheet: "2026-sheet",
        row: 6,
        year: 2026,
        date: "2026-12-30",
        dateDisplay: "30.12.2026",
        time: "10:00",
        sortKey: "2026-12-30T10:00",
        brand: "Monster",
        flavour: "Ultra (White)",
        sugar: 0,
        caffeine: 160,
        volume: 500,
        category: "Energy Drink",
      },
    ];
    const stats = computeSummaryStats(entries, {
      startIso: "2026-12-29",
      endIso: "2026-12-30",
    });
    expect(stats.activeDays).toBe(1);
    expect(stats.daysWithoutEntries).toBe(1);
    expect(stats.totalCaffeineMg).toBe(160);

    // Exactly 5 hours after 160 mg => ~80 mg active
    const decay = computeActiveCaffeineCurve(entries, new Date(2026, 11, 30, 15, 0, 0), 5);
    expect(decay.currentMg).toBe(80);
  });

  it("picks current year if present or closest available year otherwise", () => {
    expect(pickClosestYear([2026, 2027], 2026)).toBe(2026);
    expect(pickClosestYear([2026, 2027], 2027)).toBe(2027);
    expect(pickClosestYear([2026, 2027], 2028)).toBe(2027);
    expect(pickClosestYear([2025, 2027], 2026)).toBe(2025);
    expect(pickClosestYear([], 2026)).toBeNull();
  });

  it("hides XRWebGLBinding.prototype.createProjectionLayer during setSession and restores it", async () => {
    const g = globalThis as Record<string, unknown>;
    const previous = Object.getOwnPropertyDescriptor(g, "XRWebGLBinding");

    try {
      class MockXRWebGLBinding {
        createProjectionLayer() {
          return "proj-layer";
        }
      }
      g.XRWebGLBinding = MockXRWebGLBinding;

      let sawLayersInside = true;
      const result = await withLegacyXrBaseLayer(async () => {
        const Ctor = g.XRWebGLBinding as typeof MockXRWebGLBinding | undefined;
        sawLayersInside = Boolean(Ctor?.prototype && "createProjectionLayer" in Ctor.prototype);
        return "base-layer-ready";
      });

      expect(result).toBe("base-layer-ready");
      expect(sawLayersInside).toBe(false);
      expect("createProjectionLayer" in MockXRWebGLBinding.prototype).toBe(true);

      // Restores even if the wrapped call throws
      await expect(
        withLegacyXrBaseLayer(async () => {
          throw new Error("boom");
        }),
      ).rejects.toThrow("boom");
      expect("createProjectionLayer" in MockXRWebGLBinding.prototype).toBe(true);

      // Falls back to masking globalThis.XRWebGLBinding if prototype property is non-configurable
      class LockedXRWebGLBinding {}
      Object.defineProperty(LockedXRWebGLBinding.prototype, "createProjectionLayer", {
        value: () => "locked",
        configurable: false,
      });
      g.XRWebGLBinding = LockedXRWebGLBinding;

      let sawGlobalInside = true;
      await withLegacyXrBaseLayer(async () => {
        sawGlobalInside = typeof g.XRWebGLBinding !== "undefined";
      });

      expect(sawGlobalInside).toBe(false);
      expect(g.XRWebGLBinding).toBe(LockedXRWebGLBinding);
    } finally {
      if (previous) {
        Object.defineProperty(g, "XRWebGLBinding", previous);
      } else {
        delete g.XRWebGLBinding;
      }
    }
  });
});
