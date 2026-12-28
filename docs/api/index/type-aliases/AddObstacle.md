[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / AddObstacle

# Type Alias: AddObstacle

> **AddObstacle** = \{(...`input`): `object`; (`post`, `opts?`): `object`; (`wall`): `object`; \}

## Call Signature

> (...`input`): `object`

A post or a mesh, by its bounding circle: foam at the waterline and ripples round it.

### Parameters

| Parameter | Type |
| ------ | ------ |
| ...`input` | \[`input`: `Mesh`\<`BufferGeometry`\<`NormalBufferAttributes`, `BufferGeometryEventMap`\>, `Material`\<`MaterialEventMap`\> \| `Material`\<`MaterialEventMap`\>[], `Object3DEventMap`\> \| \{ `radius`: `number`; `x`: `number`; `z`: `number`; \}, `opts?`: `object`\] |

### Returns

`object`

#### remove()

> **remove**(): `void`

##### Returns

`void`

## Call Signature

> (`post`, `opts?`): `object`

The same for a fixed post or rock that waves also lap at, sending out rings.

### Parameters

| Parameter | Type |
| ------ | ------ |
| `post` | `RoundWall` |
| `opts?` | \{ `foam?`: `number`; \} |
| `opts.foam?` | `number` |

### Returns

`object`

#### remove()

> **remove**(): `void`

##### Returns

`void`

## Call Signature

> (`wall`): `object`

A fixed box or outline with vertical sides: water laps at it, rings of ripples and foam leave
it, and wind waves and swell come back off it.

### Parameters

| Parameter | Type |
| ------ | ------ |
| `wall` | [`WallObstacle`](WallObstacle.md) |

### Returns

`object`

#### remove()

> **remove**(): `void`

##### Returns

`void`
