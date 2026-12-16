[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / WaterQueries

# Class: WaterQueries

## Constructors

### Constructor

> **new WaterQueries**(`base?`): `WaterQueries`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `base?` | `Omit`\<[`WaterBody`](../interfaces/WaterBody.md), `"depthAt"` \| `"flowAt"`\> |

#### Returns

`WaterQueries`

## Properties

### time

> **time**: `number` = `0`

## Accessors

### ready

#### Get Signature

> **get** **ready**(): `boolean`

##### Returns

`boolean`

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

### clear()

> **clear**(): `void`

#### Returns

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

***

### install()

> **install**(`__namedParameters`, `rect`): `void`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `__namedParameters` | \{ `cpu`: [`WaterMapCPU`](../../bake/classes/WaterMapCPU.md); `shore`: `DataTexture`; `tex`: `DataTexture`; `dispose`(): `void`; \} |
| `__namedParameters.cpu` | [`WaterMapCPU`](../../bake/classes/WaterMapCPU.md) |
| `__namedParameters.shore` | `DataTexture` |
| `__namedParameters.tex` | `DataTexture` |
| `__namedParameters.dispose` | () => `void` |
| `rect` | [`MapRect`](../interfaces/MapRect.md) |

#### Returns

`void`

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

***

### sample()

> **sample**(`x`, `z`, `t?`): [`WaterSample`](../interfaces/WaterSample.md)

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |
| `t?` | `number` |

#### Returns

[`WaterSample`](../interfaces/WaterSample.md)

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
