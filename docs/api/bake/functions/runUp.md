[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [bake](../README.md) / runUp

# Function: runUp()

> **runUp**(`x`, `z`, `run`, `exposure`, `s`): `object`[]

The run-up fronts (m inland) of the last three bores at a point on the waterline. Index 0
is the newest. A newer front can be below an older, still draining one: it runs over it.

## Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |
| `run` | `number` |
| `exposure` | `number` |
| `s` | [`SurfShape`](../interfaces/SurfShape.md) |

## Returns

`object`[]
