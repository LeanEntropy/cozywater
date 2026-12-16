[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / WaterRenderer

# Class: WaterRenderer

## Extends

- `QuerySurface`

## Extended by

- [`Water`](Water.md)

## Constructors

### Constructor

> **new WaterRenderer**(`options`): `WaterRenderer`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `options` | [`RenderOptions`](../interfaces/RenderOptions.md) |

#### Returns

`WaterRenderer`

#### Overrides

`QuerySurface.constructor`

## Properties

### addObstacle

> `readonly` **addObstacle**: (`input`, `opts?`) => `object`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `input` | `Mesh`\<`BufferGeometry`\<`NormalBufferAttributes`, `BufferGeometryEventMap`\>, `Material`\<`MaterialEventMap`\> \| `Material`\<`MaterialEventMap`\>[], `Object3DEventMap`\> \| \{ `radius`: `number`; `x`: `number`; `z`: `number`; \} |
| `opts?` | \{ `foam?`: `number`; \} |
| `opts.foam?` | `number` |

#### Returns

`object`

##### remove()

> **remove**(): `void`

###### Returns

`void`

***

### addWakeSource

> `readonly` **addWakeSource**: (`config`) => `object`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `config` | `Source` |

#### Returns

`object`

##### remove

> **remove**: () => `void`

###### Returns

`void`

***

### mesh

> `readonly` **mesh**: `Mesh`\<`BufferGeometry`\<`NormalBufferAttributes`, `BufferGeometryEventMap`\>, `WaterMaterial`\>

***

### queries

> `readonly` **queries**: [`WaterQueries`](WaterQueries.md)

#### Overrides

`QuerySurface.queries`

***

### ready

> `readonly` **ready**: `Promise`\<`void`\>

***

### reflection

> `readonly` **reflection**: [`PlanarReflection`](../../debug/classes/PlanarReflection.md)

## Methods

### addBody()

> **addBody**(`body`): `object`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `body` | [`WaterBody`](../interfaces/WaterBody.md) |

#### Returns

`object`

##### remove

> **remove**: () => `void`

###### Returns

`void`

***

### depthAt()

> **depthAt**(`x`, `z`): `number`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |

#### Returns

`number`

#### Inherited from

`QuerySurface.depthAt`

***

### dispose()

> **dispose**(): `void`

#### Returns

`void`

***

### extend()

> **extend**(`hook`, `glsl`, `uniforms?`): `void`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `hook` | `WaterHook` |
| `glsl` | `string` |
| `uniforms?` | `Record`\<`string`, `T.IUniform`\> |

#### Returns

`void`

***

### heightAt()

> **heightAt**(`x`, `z`): `number`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |

#### Returns

`number`

#### Inherited from

`QuerySurface.heightAt`

***

### normalAt()

> **normalAt**(`x`, `z`, `out?`): `Vector3`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |
| `out?` | `Vector3` |

#### Returns

`Vector3`

#### Inherited from

`QuerySurface.normalAt`

***

### render()

> **render**(`renderer`, `scene`, `camera`, `x`, `z`, `t`, `passes`, `finish`): `void`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `renderer` | `WebGLRenderer` |
| `scene` | `Scene` |
| `camera` | `PerspectiveCamera` |
| `x` | `number` |
| `z` | `number` |
| `t` | `number` |
| `passes` | \{ `field`: `boolean`; `mirror`: `boolean`; \} |
| `passes.field` | `boolean` |
| `passes.mirror` | `boolean` |
| `finish` | () => `void` |

#### Returns

`void`

***

### sample()

> **sample**(`x`, `z`): [`WaterSample`](../interfaces/WaterSample.md)

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |

#### Returns

[`WaterSample`](../interfaces/WaterSample.md)

#### Inherited from

`QuerySurface.sample`

***

### setLighting()

> **setLighting**(`env`, `shoreWhite?`): `void`

#### Parameters

| Parameter | Type | Default value |
| ------ | ------ | ------ |
| `env` | [`WaterEnv`](../interfaces/WaterEnv.md) | `undefined` |
| `shoreWhite?` | `number` | `0` |

#### Returns

`void`

***

### setSurface()

> **setSurface**(`look`, `t`, `s`): `void`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `look` | [`WaterLook`](../interfaces/WaterLook.md) |
| `t` | `number` |
| `s` | `SurfaceSettings` |

#### Returns

`void`

***

### shoreDistanceAt()

> **shoreDistanceAt**(`x`, `z`): `number`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |

#### Returns

`number`

#### Inherited from

`QuerySurface.shoreDistanceAt`

***

### velocityAt()

> **velocityAt**(`x`, `z`, `out?`): `Vector2`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |
| `out?` | `Vector2` |

#### Returns

`Vector2`

#### Inherited from

`QuerySurface.velocityAt`
