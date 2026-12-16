[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [debug](../README.md) / SceneSources

# Class: SceneSources

## Extends

- [`WakeSources`](../../index/classes/WakeSources.md)

## Constructors

### Constructor

> **new SceneSources**(`res?`, `span?`, `maxSources?`): `SceneSources`

#### Parameters

| Parameter | Type | Default value |
| ------ | ------ | ------ |
| `res?` | `number` | `256` |
| `span?` | `number` | `64` |
| `maxSources?` | `number` | `undefined` |

#### Returns

`SceneSources`

#### Inherited from

[`WakeSources`](../../index/classes/WakeSources.md).[`constructor`](../../index/classes/WakeSources.md#constructor)

## Properties

### field

> `readonly` **field**: `WakeField`

#### Inherited from

[`WakeSources`](../../index/classes/WakeSources.md).[`field`](../../index/classes/WakeSources.md#field)

## Methods

### addWakeSource()

> **addWakeSource**(`config`): `object`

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

#### Overrides

`WakeSources.addWakeSource`

***

### dispose()

> **dispose**(): `void`

#### Returns

`void`

#### Overrides

[`WakeSources`](../../index/classes/WakeSources.md).[`dispose`](../../index/classes/WakeSources.md#dispose)

***

### focus()

> **focus**(`camera`): `Vector3` \| [`Pose`](../../index/interfaces/Pose.md)

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `camera` | `Vector3` |

#### Returns

`Vector3` \| [`Pose`](../../index/interfaces/Pose.md)

***

### update()

> **update**(`x`, `z`, `t`, `flow`): `void`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |
| `t` | `number` |
| `flow` | `Flow` |

#### Returns

`void`

#### Inherited from

[`WakeSources`](../../index/classes/WakeSources.md).[`update`](../../index/classes/WakeSources.md#update)
