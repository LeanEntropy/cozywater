[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [bake](../README.md) / BakeOptions

# Interface: BakeOptions

## Properties

### density?

> `optional` **density?**: `1` \| `2`

Samples per metre. Explicit resolution on terrain sources uses metres per sample.

***

### flow?

> `optional` **flow?**: (`x`, `z`) => \[`number`, `number`\]

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |

#### Returns

\[`number`, `number`\]

***

### flowScale?

> `optional` **flowScale?**: `number`

Max absolute velocity of one component, in m/s. Also set look.flowSpeed to this value.

***

### level?

> `optional` **level?**: `number`

***

### shade?

> `optional` **shade?**: `Surface`

***

### source?

> `optional` **source?**: [`ShoreSource`](../../index/type-aliases/ShoreSource.md)

***

### worker?

> `optional` **worker?**: () => `Worker`

Optional worker entry for the distance transform. The mask and the signed depth cross the boundary.

#### Returns

`Worker`
