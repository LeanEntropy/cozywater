[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / WakeSources

# Class: WakeSources

## Extends

- `SourceTracker`\<`WakeField`\>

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

#### Overrides

`SourceTracker<WakeField>.constructor`

## Properties

### field

> `readonly` **field**: `WakeField`

#### Inherited from

`SourceTracker.field`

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

`SourceTracker.addWakeSource`

***

### dispose()

> **dispose**(): `void`

#### Returns

`void`

#### Inherited from

`SourceTracker.dispose`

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

`SourceTracker.update`
