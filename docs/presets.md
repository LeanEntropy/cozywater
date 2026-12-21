# Choosing a look and a render budget

Pick a preset for the behaviour of the water. Pick a quality tier for the hardware. A slow current can run at High, and a stormy sea can run at Low.

| Preset | Calm | Shore period (s) | Band reach (m) | Run-up (m) | Shelf (m) | Starting behaviour |
|---|---:|---:|---:|---:|---:|---|
| pond | 0.95 | 4.5 | 3 | 0.25 | 1 | Faint rings and foam |
| lake | 0.82 | 3.4 | 8 | 0.9 | 2.5 | Calm varies by ±0.065 over 70 seconds |
| river | 0.55 | 3 | 3 | 0.4 | 1.5 | 1 m/s current and long streaks |
| sea | 0.35 | 2.6 | 14 | 1.6 | 4 | Swell enabled, strongest bands |

```js
water.setPreset("river", { blend: 4 });
```

After four seconds of updates, soften only the current and the rings.

```js
water.setPreset({ flowSpeed: 0.65, shore: { rings: 0.3 } }, { blend: 2 });
```

Each call replaces the active transition. A name supplies a full look. A partial object keeps unspecified values, starting from lake at construction. Constructor overrides under `shore` are reapplied to each new look. Use `setPreset` for settings you want to animate. Changing a look leaves terrain and flow maps in place.

## Quality

| Tier | Suggested scale | Mirror width | Wake side | Samples/m | Shader | Depth foam | Foam map | Extra mirror detail |
|---|---:|---:|---:|---:|---|---|---:|---|
| low | 0.62 | 384 | 128 | 1 | low | off | off | off |
| medium | 0.94 | 640 | 256 | 1 | full | off | 256 | off |
| high | 1.25 | 1280 | 384 | 2 | full | on | 384 | off |
| ultra | 1.25 | 1280 | 384 | 2 | full | on | 384 | on |

Medium is the default. Low caps run-up at 0.6 m. The host owns canvas resolution. Apply `tiers[tier].scale` to the renderer and resize any offscreen targets. Then call `await water.setQuality(tier)`. A partial override, for example `{ mirror: 512 }`, keeps the other current settings. Explicit reflection scale overrides the tier width. The foam map is the number of texels across the [carried foam](shore.md#foam-the-water-carries), 0 or an even number from 64 to 1024.

The old shore stays visible during a density change. A fixed source resolution or supplied SDF keeps its grid. High and Ultra need a perspective camera and a render target with a stencil buffer for depth foam. Ultra's extra layer requires `reflection.detailLayer`. See [the render loop](../examples/stage.ts) and [measurements](demo-performance.md).

[Preset and tier definitions](../packages/water/src/core/presets.ts) · [API](api/index/README.md)
