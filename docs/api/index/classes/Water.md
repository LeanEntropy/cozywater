[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / Water

# Class: Water

## Extends

- [`WaterRenderer`](WaterRenderer.md)

## Implements

- `WaterBackend`

## Constructors

### Constructor

> **new Water**(`host`): `Water`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `host` | [`WaterOptions`](../interfaces/WaterOptions.md) |

#### Returns

`Water`

#### Overrides

[`WaterRenderer`](WaterRenderer.md).[`constructor`](WaterRenderer.md#constructor)

## Properties

### addObstacle

> `readonly` **addObstacle**: [`AddObstacle`](../type-aliases/AddObstacle.md)

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`addObstacle`](WaterRenderer.md#addobstacle)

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

#### Implementation of

`WaterBackend.addWakeSource`

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`addWakeSource`](WaterRenderer.md#addwakesource)

***

### look

> `readonly` **look**: [`Preset`](../type-aliases/Preset.md)

#### Implementation of

`WaterBackend.look`

***

### mesh

> `readonly` **mesh**: `Mesh`\<`BufferGeometry`\<`NormalBufferAttributes`, `BufferGeometryEventMap`\>, `WaterMaterial`\>

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`mesh`](WaterRenderer.md#mesh)

***

### queries

> `readonly` **queries**: [`WaterQueries`](WaterQueries.md)

#### Implementation of

`WaterBackend.queries`

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`queries`](WaterRenderer.md#queries)

***

### ready

> `readonly` **ready**: `Promise`\<`void`\>

#### Implementation of

`WaterBackend.ready`

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`ready`](WaterRenderer.md#ready)

***

### rebake

> `readonly` **rebake**: () => `Promise`\<`void`\>

Reads the ground, flow and shade again after an edit. The old shore stays until it is done.

#### Returns

`Promise`\<`void`\>

#### Implementation of

`WaterBackend.rebake`

***

### reflection

> `readonly` **reflection**: [`PlanarReflection`](../../debug/classes/PlanarReflection.md)

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`reflection`](WaterRenderer.md#reflection)

***

### setLevel

> `readonly` **setLevel**: [`SetLevel`](../type-aliases/SetLevel.md)

Moves the still water to another height (m), over `over` seconds of water time or at once.
Resolves on arrival or when a later call takes over. Needs a heightmap or mesh shore.

#### Implementation of

`WaterBackend.setLevel`

## Accessors

### level

#### Get Signature

> **get** **level**(): `number`

Height (m) of the still water in the current frame.

##### Returns

`number`

#### Implementation of

`WaterBackend.level`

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

#### Overrides

[`WaterRenderer`](WaterRenderer.md).[`addBody`](WaterRenderer.md#addbody)

***

### addDisturber()

> **addDisturber**(`body`): `object`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `body` | [`Disturber`](../interfaces/Disturber.md) |

#### Returns

`object`

##### remove

> **remove**: () => `boolean`

###### Returns

`boolean`

#### Implementation of

`WaterBackend.addDisturber`

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`addDisturber`](WaterRenderer.md#adddisturber)

***

### applySwash()

> **applySwash**(`material`): `void`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `material` | `Material` |

#### Returns

`void`

***

### configureInteractive()

> **configureInteractive**(`renderer`, `tier`, `options`): `boolean`

Replacing the patch clears moving bodies and pending splashes.
Returns false when disabled by the Low tier default.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `renderer` | `WebGLRenderer` |
| `tier` | [`Tier`](../type-aliases/Tier.md) |
| `options` | [`InteractiveOptions`](../interfaces/InteractiveOptions.md) |

#### Returns

`boolean`

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`configureInteractive`](WaterRenderer.md#configureinteractive)

***

### debugState()

> **debugState**(): `object`

#### Returns

`object`

##### bodies

> **bodies**: `number`

##### level

> **level**: `number`

##### quality

> **quality**: `object`

###### quality.contactFoam

> **contactFoam**: `boolean`

###### quality.density

> **density**: `1` \| `2`

###### quality.detail

> **detail**: `boolean`

###### quality.foamMap

> **foamMap**: `number`

Texels across the carried foam map, or 0 to draw the wash without one.

###### quality.full

> **full**: `boolean`

###### quality.grid

> **grid**: `number`

Segments around the surface grid. The spacing near the camera is 38.4 / grid metres,
which sets the shortest wind wave the mesh can carry.

###### quality.mirror

> **mirror**: `number`

###### quality.scale

> **scale**: `number`

###### quality.wake

> **wake**: `number`

##### ready

> **ready**: `boolean`

##### shoreWidth

> **shoreWidth**: `number` \| `undefined`

##### sources

> **sources**: `object`[]

##### time

> **time**: `number`

##### trail

> **trail**: `number`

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

#### Implementation of

`WaterBackend.depthAt`

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`depthAt`](WaterRenderer.md#depthat)

***

### disableInteractive()

> **disableInteractive**(): `void`

#### Returns

`void`

#### Implementation of

`WaterBackend.disableInteractive`

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`disableInteractive`](WaterRenderer.md#disableinteractive)

***

### dispose()

> **dispose**(): `void`

#### Returns

`void`

#### Implementation of

`WaterBackend.dispose`

#### Overrides

[`WaterRenderer`](WaterRenderer.md).[`dispose`](WaterRenderer.md#dispose)

***

### enableInteractive()

> **enableInteractive**(`options`): `boolean`

Replacing the patch clears moving bodies and pending splashes.
Returns false when disabled by the Low tier default.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `options` | [`InteractiveOptions`](../interfaces/InteractiveOptions.md) |

#### Returns

`boolean`

#### Implementation of

`WaterBackend.enableInteractive`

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

#### Overrides

[`WaterRenderer`](WaterRenderer.md).[`extend`](WaterRenderer.md#extend)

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

#### Implementation of

`WaterBackend.heightAt`

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`heightAt`](WaterRenderer.md#heightat)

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

#### Implementation of

`WaterBackend.normalAt`

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`normalAt`](WaterRenderer.md#normalat)

***

### removeDisturber()

> **removeDisturber**(`body`): `boolean`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `body` | [`Disturber`](../interfaces/Disturber.md) |

#### Returns

`boolean`

#### Implementation of

`WaterBackend.removeDisturber`

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`removeDisturber`](WaterRenderer.md#removedisturber)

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

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`render`](WaterRenderer.md#render)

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

#### Implementation of

`WaterBackend.sample`

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`sample`](WaterRenderer.md#sample)

***

### setEnvironment()

> **setEnvironment**(`env`): `void`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `env` | `"auto"` \| `Partial`\<[`WaterEnv`](../interfaces/WaterEnv.md)\> |

#### Returns

`void`

#### Implementation of

`WaterBackend.setEnvironment`

***

### setGrid()

> **setGrid**(`segs`): `boolean`

Rebuild the surface grid with `segs` segments around (QualitySettings.grid).

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `segs` | `number` |

#### Returns

`boolean`

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`setGrid`](WaterRenderer.md#setgrid)

***

### setLighting()

> **setLighting**(`env`, `white?`): `void`

#### Parameters

| Parameter | Type | Default value |
| ------ | ------ | ------ |
| `env` | [`WaterEnv`](../interfaces/WaterEnv.md) | `undefined` |
| `white?` | `number` | `0` |

#### Returns

`void`

#### Implementation of

`WaterBackend.setLighting`

#### Overrides

[`WaterRenderer`](WaterRenderer.md).[`setLighting`](WaterRenderer.md#setlighting)

***

### setPreset()

> **setPreset**(`preset`, `options?`): `void`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `preset` | [`PresetInput`](../type-aliases/PresetInput.md) |
| `options?` | \{ `blend?`: `number`; \} |
| `options.blend?` | `number` |

#### Returns

`void`

#### Implementation of

`WaterBackend.setPreset`

***

### setQuality()

> **setQuality**(`tier`): `Promise`\<`void`\>

Render switches take effect immediately. Await for a changed SDF density.
Existing water remains visible while the replacement field bakes.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `tier` | [`Tier`](../type-aliases/Tier.md) \| `Partial`\<[`QualitySettings`](../interfaces/QualitySettings.md)\> |

#### Returns

`Promise`\<`void`\>

#### Implementation of

`WaterBackend.setQuality`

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

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`setSurface`](WaterRenderer.md#setsurface)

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

#### Implementation of

`WaterBackend.shoreDistanceAt`

#### Overrides

[`WaterRenderer`](WaterRenderer.md).[`shoreDistanceAt`](WaterRenderer.md#shoredistanceat)

***

### splash()

> **splash**(`pos`, `strength`, `radius`): `boolean`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `pos` | [`WaterPoint`](../interfaces/WaterPoint.md) |
| `strength` | `number` |
| `radius` | `number` |

#### Returns

`boolean`

#### Implementation of

`WaterBackend.splash`

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`splash`](WaterRenderer.md#splash)

***

### terrainSwashChunk()

> **terrainSwashChunk**(): `object`

Prepend these definitions, then call cwSwashVertex(position) in the
vertex shader and cwSwashFragment(litRGB) before fog in the fragment.

#### Returns

`object`

##### fragment

> **fragment**: `string`

##### uniforms

> **uniforms**: `object` = `shader.uniforms`

###### Index Signature

\[`uniform`: `string`\]: `IUniform`\<`any`\>

##### vertex

> **vertex**: `string`

***

### update()

> **update**(`dt`): `void`

Call once before the host renders. Offscreen passes never run inside a mirror draw.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `dt` | `number` |

#### Returns

`void`

#### Implementation of

`WaterBackend.update`

***

### updateInteractive()

> **updateInteractive**(`renderer`, `dt`): `void`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `renderer` | `WebGLRenderer` |
| `dt` | `number` |

#### Returns

`void`

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`updateInteractive`](WaterRenderer.md#updateinteractive)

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

#### Implementation of

`WaterBackend.velocityAt`

#### Inherited from

[`WaterRenderer`](WaterRenderer.md).[`velocityAt`](WaterRenderer.md#velocityat)
