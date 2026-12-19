[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [bake](../README.md) / surfWave

# Function: surfWave()

> **surfWave**(`x`, `z`, `sd`, `depth`, `exposure`, `height`, `reach`, `s`): `object`

Surface height (m above the level), its gradient along the seaward direction and the
whitewater cover of the travelling crests at a wet point. `height` is the crest height
(m) at full forcing, `reach` the distance (m) over which the crests rise from the open water.

## Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |
| `sd` | `number` |
| `depth` | `number` |
| `exposure` | `number` |
| `height` | `number` |
| `reach` | `number` |
| `s` | [`SurfShape`](../interfaces/SurfShape.md) |

## Returns

`object`

### foam

> **foam**: `number` = `0`

### height

> **height**: `number` = `0`

### near

> **near**: `number` = `0`

### slope

> **slope**: `number` = `0`
