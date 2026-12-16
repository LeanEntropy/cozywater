[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [debug](../README.md) / PlanarReflection

# Class: PlanarReflection

## Constructors

### Constructor

> **new PlanarReflection**(`scale?`, `mips?`, `layers?`, `detailLayer?`): `PlanarReflection`

#### Parameters

| Parameter | Type | Default value |
| ------ | ------ | ------ |
| `scale?` | `number` | `0.5` |
| `mips?` | `boolean` | `true` |
| `layers?` | readonly `number`[] | `...` |
| `detailLayer?` | `number` | `REFLECT_DETAIL_LAYER` |

#### Returns

`PlanarReflection`

## Properties

### camera

> `readonly` **camera**: `PerspectiveCamera`

***

### level

> **level**: `number` = `0`

***

### scale

> **scale**: `number`

***

### target

> `readonly` **target**: `WebGLRenderTarget`

***

### textureMatrix

> `readonly` **textureMatrix**: `Matrix4`

bias * reflProj * reflView: world point on the plane -> reflection texture coords

## Accessors

### detail

#### Get Signature

> **get** **detail**(): `boolean`

##### Returns

`boolean`

#### Set Signature

> **set** **detail**(`on`): `void`

'full': sky + backdrop + raft + near detail; 'far': sky + backdrop + raft only

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `on` | `boolean` |

##### Returns

`void`

## Methods

### dispose()

> **dispose**(): `void`

#### Returns

`void`

***

### render()

> **render**(`renderer`, `scene`, `camera`): `boolean`

Render the mirror for `camera`. Returns false if the camera is below the plane.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `renderer` | `WebGLRenderer` |
| `scene` | `Scene` |
| `camera` | `PerspectiveCamera` |

#### Returns

`boolean`

***

### setSize()

> **setSize**(`w`, `h`): `void`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `w` | `number` |
| `h` | `number` |

#### Returns

`void`
