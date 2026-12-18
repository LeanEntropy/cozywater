[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / presetWindWaves

# Function: presetWindWaves()

> **presetWindWaves**(`p`, `time`): `object`

The preset's wind waves at a time: amplitude (m), wind direction and bank shelter. Height
queries and both renderers read these three numbers.

## Parameters

| Parameter | Type |
| ------ | ------ |
| `p` | [`Preset`](../type-aliases/Preset.md) |
| `time` | `number` |

## Returns

`object`

### amp

> **amp**: `number`

### dirDeg

> **dirDeg**: `number` = `p.windDirDeg`

### shelter

> **shelter**: `number`
