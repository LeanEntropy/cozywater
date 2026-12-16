[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / swellHeight

# Function: swellHeight()

> **swellHeight**(`x`, `z`, `t`, `ampScale`, `waves?`, `orbit?`): `number`

Gerstner height at a world (x, z) for a given amplitude scale (four fixed-point steps for
the horizontal displacement; measured against the shader: <= 0.5 cm, test/parity).

## Parameters

| Parameter | Type | Default value |
| ------ | ------ | ------ |
| `x` | `number` | `undefined` |
| `z` | `number` | `undefined` |
| `t` | `number` | `undefined` |
| `ampScale` | `number` | `undefined` |
| `waves?` | readonly [`Wave`](../interfaces/Wave.md)[] | `SWELL` |
| `orbit?` | `Vector2` | `undefined` |

## Returns

`number`
