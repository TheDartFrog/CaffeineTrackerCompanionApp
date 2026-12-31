import type { DrinkCategory } from "../types";

export interface CupDimensions {
  bottomOffsetCm: number;   // Stem / base lift off table (0 for flat cups, >0 for wine-glass-like cafe glasses)
  bottomDiameterCm: number; // Outer diameter at liquid bottom
  topDiameterCm: number;    // Outer diameter at liquid surface
  liquidHeightCm: number;   // Height of liquid itself (from bottomOffsetCm upward)
  wallThicknessMm: number;  // 2 = thin glass/paper, 4 = standard mug, 6 = thick ceramic
  iceFactor: number;        // 1.0 = no ice, 0.85 = light ice, 0.7 = lots of ice
}

export interface CupShapePreset {
  id: string;
  label: string;
  dims: CupDimensions;
}

export const CUP_SHAPE_PRESETS: CupShapePreset[] = [
  {
    id: "espresso",
    label: "Espresso Cup",
    dims: {
      bottomOffsetCm: 0.4,
      bottomDiameterCm: 4.4,
      topDiameterCm: 5.8,
      liquidHeightCm: 4.0,
      wallThicknessMm: 5,
      iceFactor: 1.0,
    },
  },
  {
    id: "flat-white",
    label: "Cafe Mug",
    dims: {
      bottomOffsetCm: 0.6,
      bottomDiameterCm: 6.8,
      topDiameterCm: 8.2,
      liquidHeightCm: 7.5,
      wallThicknessMm: 4,
      iceFactor: 1.0,
    },
  },
  {
    id: "stemmed-latte",
    label: "Stemmed Glass",
    dims: {
      bottomOffsetCm: 5.5,
      bottomDiameterCm: 5.2,
      topDiameterCm: 7.8,
      liquidHeightCm: 10.0,
      wallThicknessMm: 2,
      iceFactor: 1.0,
    },
  },
  {
    id: "tall-paper",
    label: "Tall Paper Cup",
    dims: {
      bottomOffsetCm: 0.5,
      bottomDiameterCm: 6.0,
      topDiameterCm: 8.8,
      liquidHeightCm: 11.5,
      wallThicknessMm: 2,
      iceFactor: 1.0,
    },
  },
  {
    id: "iced-cup",
    label: "Iced Tall Glass",
    dims: {
      bottomOffsetCm: 1.0,
      bottomDiameterCm: 6.4,
      topDiameterCm: 8.4,
      liquidHeightCm: 12.5,
      wallThicknessMm: 2,
      iceFactor: 0.7,
    },
  },
];

export interface CafeDrinkPreset {
  id: string;
  label: string;
  category: DrinkCategory;
  mode: "shots" | "per_ml";
  mgPerShot?: number;
  mgPerMl?: number;
  defaultSugarG: number;
  noteHint: string;
}

export const CAFE_DRINK_PRESETS: CafeDrinkPreset[] = [
  {
    id: "latte",
    label: "Cafe Latte",
    category: "Coffee",
    mode: "shots",
    mgPerShot: 68,
    defaultSugarG: 0,
    noteHint: "Espresso + steamed milk",
  },
  {
    id: "cappuccino",
    label: "Cappuccino",
    category: "Coffee",
    mode: "shots",
    mgPerShot: 68,
    defaultSugarG: 0,
    noteHint: "Espresso + milk foam",
  },
  {
    id: "flat-white",
    label: "Flat White",
    category: "Coffee",
    mode: "shots",
    mgPerShot: 70,
    defaultSugarG: 0,
    noteHint: "Usually double ristretto/espresso",
  },
  {
    id: "americano",
    label: "Americano",
    category: "Coffee",
    mode: "shots",
    mgPerShot: 68,
    defaultSugarG: 0,
    noteHint: "Espresso + hot water",
  },
  {
    id: "espresso",
    label: "Espresso",
    category: "Coffee",
    mode: "shots",
    mgPerShot: 68,
    defaultSugarG: 0,
    noteHint: "~68 mg per shot",
  },
  {
    id: "filter",
    label: "Filter / Drip / Pour-Over",
    category: "Coffee",
    mode: "per_ml",
    mgPerMl: 0.58,
    defaultSugarG: 0,
    noteHint: "~58 mg per 100 ml",
  },
  {
    id: "cold-brew",
    label: "Cold Brew",
    category: "Coffee",
    mode: "per_ml",
    mgPerMl: 0.85,
    defaultSugarG: 0,
    noteHint: "~85 mg per 100 ml",
  },
  {
    id: "matcha",
    label: "Matcha Latte",
    category: "Other",
    mode: "per_ml",
    mgPerMl: 0.28,
    defaultSugarG: 0,
    noteHint: "~70 mg in a 250 ml cup",
  },
  {
    id: "black-tea",
    label: "Black Tea",
    category: "Other",
    mode: "per_ml",
    mgPerMl: 0.2,
    defaultSugarG: 0,
    noteHint: "~50 mg in a 250 ml mug",
  },
  {
    id: "green-tea",
    label: "Green Tea",
    category: "Other",
    mode: "per_ml",
    mgPerMl: 0.12,
    defaultSugarG: 0,
    noteHint: "~30 mg in a 250 ml mug",
  },
  {
    id: "energy",
    label: "Standard Energy Drink",
    category: "Energy Drink",
    mode: "per_ml",
    mgPerMl: 0.32,
    defaultSugarG: 0,
    noteHint: "Standard EU 32 mg / 100 ml",
  },
];

/**
 * Computes internal liquid volume in milliliters (1 cm^3 = 1 ml) from outer cup dimensions
 * modeled as a truncated cone (frustum), accounting for wall thickness and optional ice displacement.
 */
export function calculateCupVolumeMl(dims: CupDimensions): number {
  const wallCm = Math.max(0, dims.wallThicknessMm) / 10;
  const rBottom = Math.max(0.25, dims.bottomDiameterCm / 2 - wallCm);
  const rTop = Math.max(0.25, dims.topDiameterCm / 2 - wallCm);
  const h = Math.max(0.5, dims.liquidHeightCm);

  const rawCm3 = ((Math.PI * h) / 3) * (rBottom * rBottom + rBottom * rTop + rTop * rTop);
  const adjusted = rawCm3 * Math.min(1, Math.max(0.3, dims.iceFactor));
  // Round to nearest 5 ml for realistic precision
  return Math.max(5, Math.round(adjusted / 5) * 5);
}

export function suggestShotCount(volumeMl: number, presetId: string): number {
  if (presetId === "flat-white") return 2;
  if (presetId === "espresso") return volumeMl >= 50 ? 2 : 1;
  if (volumeMl <= 220) return 1;
  if (volumeMl <= 420) return 2;
  return 3;
}

export function estimateCaffeineMg(
  volumeMl: number,
  preset: CafeDrinkPreset,
  shotCountOverride?: number,
): number {
  if (preset.mode === "shots") {
    const shots = shotCountOverride ?? suggestShotCount(volumeMl, preset.id);
    return Math.round(shots * (preset.mgPerShot ?? 68));
  }
  return Math.round((volumeMl * (preset.mgPerMl ?? 0.32)) / 5) * 5;
}
