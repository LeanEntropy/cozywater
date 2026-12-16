[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [debug](../README.md) / SceneSources

# Class: SceneSources

## Extends

- `SceneTracker`\<`WakeField`\>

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

#### Overrides

`SceneTracker<WakeField>.constructor`

## Properties

### field

> `readonly` **field**: `WakeField`

#### Inherited from

`SceneTracker.field`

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

#### Inherited from

`SceneTracker.addWakeSource`

***

### dispose()

> **dispose**(): `void`

#### Returns

`void`

#### Inherited from

`SceneTracker.dispose`

***

### focus()

> **focus**(`camera`): `Vector3` \| [`Pose`](../../index/interfaces/Pose.md)

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `camera` | `Vector3` |

#### Returns

`Vector3` \| [`Pose`](../../index/interfaces/Pose.md)

#### Inherited from

`SceneTracker.focus`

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

`SceneTracker.update`
