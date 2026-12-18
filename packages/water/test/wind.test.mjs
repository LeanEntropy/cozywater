import assert from "node:assert/strict";
import {
  blendPreset,
  presets,
  presetWaves,
  presetWindWaves,
  quality,
  resolvePreset,
  tiers,
  waveForcing,
  windShelter,
  windWaveAmplitude,
  windWaveHeight,
} from "cozywater";
import { waterAt } from "cozywater/bake";
import { test } from "vitest";

test("shore forcing follows fetch and local wind while remote swell survives a lull", () => {
  const still = waveForcing(0, 1);
  const river = waveForcing(1, 0.14);
  const sea = waveForcing(1, 1);
  assert.equal(still.strength, 0);
  assert.equal(still.swell, 0);
  for (const key of ["frequency", "strength", "swell"]) {
    assert.ok(still[key] < river[key] && river[key] < sea[key]);
  }
  assert.ok(waveForcing(0, 1, 0.2).swell > 0);
});

test("wind converts once, blends through calm and never sticks to later presets", () => {
  const quiet = resolvePreset({ wind: 0, calmRange: 0 });
  const windy = resolvePreset({ wind: 1 }, quiet);
  assert.equal(presetWaves(quiet, 33).strength, 0);
  assert.equal(blendPreset(quiet, windy, 0.5).calm, 0.5);
  assert.equal(resolvePreset({ calm: 0.8 }, windy).calm, 0.8);
  for (const bad of [{ wind: -1 }, { shore: { fetch: 2 } }, { shore: { distantSwell: -0.1 } }])
    assert.throws(() => resolvePreset(bad));
});

test("wind waves need wind, stay a few centimetres on calm water and follow the look", () => {
  assert.equal(windWaveAmplitude(0, 1), 0);
  assert.equal(presetWindWaves(resolvePreset({ wind: 0, calmRange: 0 }), 12).amp, 0);
  assert.equal(presetWindWaves(resolvePreset({ windWaves: 0 }), 12).amp, 0);
  const amp = (id) => presetWindWaves({ ...presets[id], calmRange: 0 }, 0).amp;
  assert.ok(amp("pond") < amp("lake") && amp("lake") < amp("river") && amp("river") < amp("sea"));
  assert.ok(amp("lake") > 0.02 && amp("lake") < 0.04);
  assert.ok(amp("sea") < 0.14);
  assert.equal(blendPreset(presets.lake, { ...presets.lake, windWaves: 3 }, 0.5).windWaves, 2);
});

test("wind wave heights are normalised, turn with the wind and rest under a sheltered bank", () => {
  // Significant amplitude = half the significant height = 2 standard deviations.
  let square = 0,
    peak = 0;
  const count = 20000;
  for (let i = 0; i < count; i++) {
    const h = windWaveHeight(i * 0.731, i * -0.377, i * 0.193, 1, 30);
    square += h * h;
    peak = Math.max(peak, Math.abs(h));
  }
  assert.ok(Math.abs(2 * Math.sqrt(square / count) - 1) < 0.03);
  assert.ok(peak > 1.2 && peak < 1.75);
  assert.equal(windWaveHeight(3, 4, 5, 0, 30), 0);
  // Turning the wind turns the whole field with it.
  const turned = windWaveHeight(-4, 3, 5, 1, 120);
  assert.ok(Math.abs(turned - windWaveHeight(3, 4, 5, 1, 30)) < 1e-9);
  assert.equal(windShelter(0, 0), 0);
  assert.equal(windShelter(0.5, 0), 1);
  assert.ok(windShelter(1, 0.6) < windShelter(1, 0) && windShelter(4, 1) === 1);
  assert.ok(Math.abs(windShelter(0.5, 1) - 0.5) < 0.02);
});

test("height queries add the same wind waves the surface shader displaces", () => {
  const wind = { amp: 0.03, dirDeg: 75, shelter: 0.6 };
  const body = {
    id: "tarn",
    priority: 1,
    level: 2,
    depthAt: (x) => x,
    flowAt: () => [0, 0],
    flowSpeed: () => 0,
    swellAmp: () => 0,
    windWaves: () => wind,
  };
  for (const [x, z, t] of [
    [0.3, 5, 1.5],
    [1.2, -40, 7],
    [6, 300, 912.25],
  ]) {
    const expected =
      2 + windWaveHeight(x, z, t, wind.amp * windShelter(x, wind.shelter), wind.dirDeg);
    assert.equal(waterAt([body], x, z, t).height, expected);
  }
  assert.equal(waterAt([{ ...body, windWaves: undefined }], 6, 3, 4).height, 2);
  wind.amp = 0;
  assert.equal(waterAt([body], 6, 3, 4).height, 2);
});

test("every tier carries a surface grid fine enough for the wind waves", () => {
  for (const tier of ["low", "medium", "high", "ultra"]) assert.ok(tiers[tier].grid >= 128);
  assert.ok(tiers.low.grid < tiers.medium.grid && tiers.high.grid < tiers.ultra.grid);
  assert.equal(quality({ mirror: 512 }).grid, tiers.medium.grid);
  assert.throws(() => quality({ grid: 8 }));
});
