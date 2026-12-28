[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / WaterBody

# Interface: WaterBody

## Properties

### id

> `readonly` **id**: `string`

***

### level

> `readonly` **level**: `number`

surface level (m)

***

### priority

> `readonly` **priority**: `number`

unique; the wet body with the highest priority owns a point (see the header)

## Methods

### depthAt()

> **depthAt**(`x`, `z`): `number`

depth below the level at (x, z); <= 0 means outside / dry

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |

#### Returns

`number`

***

### flowAt()

> **flowAt**(`x`, `z`): \[`number`, `number`\]

unit-scaled flow (the water map's GB), multiplied by the body's flow speed

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |

#### Returns

\[`number`, `number`\]

***

### flowSpeed()

> **flowSpeed**(): `number`

current flow speed m/s and swell amplitude (from the body's live look)

#### Returns

`number`

***

### surfAt()?

> `optional` **surfAt**(`x`, `z`, `depth`, `t`): `number`

height (m) of the travelling surf crests at a wet point of the given depth at time t
(absent: none). The base water of `Water` reads the shore map and the same function as
both shaders (core/surf.ts).

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |
| `depth` | `number` |
| `t` | `number` |

#### Returns

`number`

***

### swellAmp()

> **swellAmp**(): `number`

#### Returns

`number`

***

### swellFade()?

> `optional` **swellFade**(): readonly \[`number`, `number`\]

#### Returns

readonly \[`number`, `number`\]

***

### swellWaves()?

> `optional` **swellWaves**(): readonly [`Wave`](Wave.md)[]

the body's own wave set (absent: the kit's SWELL) and the depths (m) between which
its swell fades in (absent: 1.5 .. 8). The shader reads the same numbers (uWaveA/B, uSwellFade).

#### Returns

readonly [`Wave`](Wave.md)[]

***

### wallAt()?

> `optional` **wallAt**(`x`, `z`, `depth`, `windAmp`, `swellAmp`, `t`): `number`

height (m) that solid walls add by lapping, by sending wind waves and swell of the given amplitudes
back and by sheltering the water behind them (absent: none, core/walls.ts).

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |
| `depth` | `number` |
| `windAmp` | `number` |
| `swellAmp` | `number` |
| `t` | `number` |

#### Returns

`number`

***

### windWaves()?

> `optional` **windWaves**(): `object`

live wind waves: significant amplitude (m), wind direction and bank shelter (absent:
none). The shader reads the same numbers (uWindWaves).

#### Returns

`object`

##### amp

> `readonly` **amp**: `number`

##### dirDeg

> `readonly` **dirDeg**: `number`

##### shelter

> `readonly` **shelter**: `number`
