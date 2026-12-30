[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / ShoreOptions

# Interface: ShoreOptions

## Extends

- `Omit`\<[`BakeOptions`](../../bake/interfaces/BakeOptions.md), `"level"` \| `"density"`\>

## Properties

### flow?

> `optional` **flow?**: (`x`, `z`) => \[`number`, `number`\]

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |

#### Returns

\[`number`, `number`\]

#### Inherited from

[`BakeOptions`](../../bake/interfaces/BakeOptions.md).[`flow`](../../bake/interfaces/BakeOptions.md#flow)

***

### flowScale?

> `optional` **flowScale?**: `number`

Max absolute velocity of one component, in m/s. Also set look.flowSpeed to this value.

#### Inherited from

[`BakeOptions`](../../bake/interfaces/BakeOptions.md).[`flowScale`](../../bake/interfaces/BakeOptions.md#flowscale)

***

### foam?

> `optional` **foam?**: `false` \| \{ `carry?`: `boolean`; `erosion?`: `number`; `rings?`: `number`; `streaks?`: `number`; `waterline?`: `number`; \}

Rings from 0 to 1 control the incoming arc. Values up to 2 also wrap foam around obstacles as wind and swell increase.

#### Union Members

`false`

***

##### Type Literal

\{ `carry?`: `boolean`; `erosion?`: `number`; `rings?`: `number`; `streaks?`: `number`; `waterline?`: `number`; \}

##### carry?

> `optional` **carry?**: `boolean`

Breaking waves leave foam that the water carries up the sand and back. Default true.
Needs a tier with a foam map (Medium and up) and enough wind or swell to break.

##### erosion?

> `optional` **erosion?**: `number`

##### rings?

> `optional` **rings?**: `number`

##### streaks?

> `optional` **streaks?**: `number`

##### waterline?

> `optional` **waterline?**: `number`

***

### incidence?

> `optional` **incidence?**: `number`

***

### ramp?

> `optional` **ramp?**: `object`

#### deep?

> `optional` **deep?**: `string`

#### shallow?

> `optional` **shallow?**: `string`

#### sheet?

> `optional` **sheet?**: `string`

#### shelf?

> `optional` **shelf?**: `number`

***

### setPeriod?

> `optional` **setPeriod?**: `number`

***

### shade?

> `optional` **shade?**: `Surface`

#### Inherited from

[`BakeOptions`](../../bake/interfaces/BakeOptions.md).[`shade`](../../bake/interfaces/BakeOptions.md#shade)

***

### source?

> `optional` **source?**: [`ShoreSource`](../type-aliases/ShoreSource.md)

#### Inherited from

[`BakeOptions`](../../bake/interfaces/BakeOptions.md).[`source`](../../bake/interfaces/BakeOptions.md#source)

***

### swash?

> `optional` **swash?**: `false` \| \{ `height?`: `number`; `lace?`: `boolean`; \}

***

### variation?

> `optional` **variation?**: `number`

***

### waveBands?

> `optional` **waveBands?**: `false` \| \{ `amplitude?`: `number`; `crowding?`: `number`; `period?`: `number`; `reach?`: `number`; \}

***

### worker?

> `optional` **worker?**: () => `Worker`

Optional worker entry for the distance transform. The mask and the signed depth cross the boundary.

#### Returns

`Worker`

#### Inherited from

[`BakeOptions`](../../bake/interfaces/BakeOptions.md).[`worker`](../../bake/interfaces/BakeOptions.md#worker)
