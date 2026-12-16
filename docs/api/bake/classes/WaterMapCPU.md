[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [bake](../README.md) / WaterMapCPU

# Class: WaterMapCPU

The shader's mapSample() on the CPU: the same RGBA8 bytes, the same bilinear filter with
clamp-to-edge and texel centres, the same out-of-rect default (uDefaultDepth, still, sun 1).

## Constructors

### Constructor

> **new WaterMapCPU**(`data`, `res`, `rect`, `defaultDepth`, `rows?`): `WaterMapCPU`

#### Parameters

| Parameter | Type | Default value |
| ------ | ------ | ------ |
| `data` | `Uint8Array` | `undefined` |
| `res` | `number` | `undefined` |
| `rect` | [`MapRect`](../../index/interfaces/MapRect.md) | `undefined` |
| `defaultDepth` | `number` | `undefined` |
| `rows?` | `number` | `res` |

#### Returns

`WaterMapCPU`

## Properties

### data

> `readonly` **data**: `Uint8Array`

***

### defaultDepth

> `readonly` **defaultDepth**: `number`

***

### rect

> `readonly` **rect**: [`MapRect`](../../index/interfaces/MapRect.md)

***

### res

> `readonly` **res**: `number`

***

### rows

> `readonly` **rows**: `number`

## Methods

### raw()

> **raw**(`x`, `z`, `out`): \[`number`, `number`, `number`, `number`\]

raw channel values 0..1 (R depth / range, GB flow * 0.5 + 0.5, A sun)

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |
| `out` | \[`number`, `number`, `number`, `number`\] |

#### Returns

\[`number`, `number`, `number`, `number`\]

***

### sample()

> **sample**(`x`, `z`): `WaterMapSample`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |

#### Returns

`WaterMapSample`

***

### fromTexture()

> `static` **fromTexture**(`tex`, `rect`, `defaultDepth`): `WaterMapCPU`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `tex` | `DataTexture` |
| `rect` | [`MapRect`](../../index/interfaces/MapRect.md) |
| `defaultDepth` | `number` |

#### Returns

`WaterMapCPU`
