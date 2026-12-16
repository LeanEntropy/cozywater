[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / WakeSources

# Class: WakeSources

## Extended by

- [`SceneSources`](../../debug/classes/SceneSources.md)

## Constructors

### Constructor

> **new WakeSources**(`res?`, `span?`, `maxSources?`): `WakeSources`

#### Parameters

| Parameter | Type | Default value |
| ------ | ------ | ------ |
| `res?` | `number` | `256` |
| `span?` | `number` | `64` |
| `maxSources?` | `number` | `undefined` |

#### Returns

`WakeSources`

## Properties

### field

> `readonly` **field**: `WakeField`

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

***

### dispose()

> **dispose**(): `void`

#### Returns

`void`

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
