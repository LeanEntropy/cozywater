[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / Floater

# Class: Floater

Four probes in local space. Dry samples use the centre or the last
floating height, so a beached object never accumulates infinite tilt.

## Constructors

### Constructor

> **new Floater**(`water`, `options`): `Floater`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `water` | `Surface` |
| `options` | [`FloatOptions`](../interfaces/FloatOptions.md) & `object` |

#### Returns

`Floater`

## Accessors

### pitch

#### Get Signature

> **get** **pitch**(): `number`

##### Returns

`number`

***

### roll

#### Get Signature

> **get** **roll**(): `number`

##### Returns

`number`

***

### y

#### Get Signature

> **get** **y**(): `number`

##### Returns

`number`

## Methods

### update()

> **update**(`position`, `yaw`, `dt?`): `void`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `position` | `Point` |
| `yaw` | `number` |
| `dt?` | `number` |

#### Returns

`void`
