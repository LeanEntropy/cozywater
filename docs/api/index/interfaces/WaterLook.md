[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / WaterLook

# Interface: WaterLook

## Properties

### absorb

> **absorb**: `number`

absorption, 1/m: how fast the bed disappears. ~0.35 clear lake, 1.4 tannin fen

***

### calm

> **calm**: `number`

0 = choppy-ish .. 1 = glass. The one shared dial.

***

### chop

> **chop**: `number`

minimum ripple amplitude whatever the calm (so "calm" water still moves), 0..1

***

### deep

> **deep**: `string`

scattered colour of deep water (sRGB hex); the colour you see where the bed is gone

***

### flowDirDeg

> **flowDirDeg**: `number`

flow direction in degrees when the body has no flow map (0 = +x, 90 = +z)

***

### flowSpeed

> **flowSpeed**: `number`

flow speed scale, m/s (multiplies the body's flow map or flowDir)

***

### glitter

> **glitter**: `number`

sun/moon glitter multiplier

***

### glowColor

> **glowColor**: `string`

sRGB hex of the wake glow

***

### mirrorBoost

> **mirrorBoost**: `number`

extra base reflectance at glass (0..1): glass calm reads as a mirror even near the camera

***

### rain

> **rain**: `number`

rain-ring amount 0..1

***

### reflection

> **reflection**: `number`

reflection strength multiplier (1 = physical fresnel; >1 = more mirror, art)

***

### rippleScale

> **rippleScale**: `number`

ripple size multiplier (1 = ~3.5 m tile)

***

### scatter

> **scatter**: `number`

sun scatter through the wave faces (the teal glow toward the sun), 0 = off

***

### shallow

> **shallow**: `string`

scattered colour of shallow water (sRGB hex); the tint over the visible bed

***

### shelter

> **shelter**: `number`

0..1: how much sheltered shallows (near the bank) stay glassy while the open water ripples

***

### shoreFoam

> **shoreFoam**: `number`

soft, broken foam where the water laps the shore, 0 = none

***

### swell

> **swell**: `number`

swell amplitude multiplier (sea only; 0 for lake/river/fen)

***

### swellDepth

> **swellDepth**: `number`

depth (m) at which the swell reaches full height (it starts at 0.19 x this)

***

### wakeFoam

> **wakeFoam**: `number`

foam of the wake field (stern wash, bow arms, round rocks), 0 = none

***

### wakeGlow

> **wakeGlow**: `number`

night wake glow (sea-glow) 0..1

***

### windDirDeg

> **windDirDeg**: `number`

wind direction in degrees (ripple drift, cat's-paw drift)

***

### windWaves

> **windWaves**: `number`

height multiplier of the short wind waves that displace the surface (1 = what the wind
and fetch raise, 0 = a flat sheet with shaded ripples only)
