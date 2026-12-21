[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [bake](../README.md) / boreFoam

# Function: boreFoam()

> **boreFoam**(`age`, `peak`): `number`

Strength 0..1 of the foam a bore's front churns up, `age` cycles after it reached the
waterline. It starts from nothing, grows as the front runs up the sand and then only fades:
through the turn and the whole backwash, without a step.

## Parameters

| Parameter | Type |
| ------ | ------ |
| `age` | `number` |
| `peak` | `number` |

## Returns

`number`
