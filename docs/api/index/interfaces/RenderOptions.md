[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / RenderOptions

# Interface: RenderOptions

## Properties

### bounds

> **bounds**: [`MapRect`](MapRect.md)

***

### controls

> **controls**: `object`

#### showWake

> **showWake**: `IUniform`\<`boolean`\>

#### wakeGain

> **wakeGain**: `IUniform`\<`number`\>

***

### depthFoam

> **depthFoam**: () => `boolean`

#### Returns

`boolean`

***

### fogChunk?

> `optional` **fogChunk?**: `string`

***

### map

> **map**: `Promise`\<\{ `cpu`: [`WaterMapCPU`](../../bake/classes/WaterMapCPU.md); `shore`: `DataTexture`; `tex`: `DataTexture`; `dispose`(): `void`; \}\>

***

### queries?

> `optional` **queries?**: [`WaterQueries`](../classes/WaterQueries.md)

***

### reflection

> **reflection**: `object`

#### detailLayer?

> `optional` **detailLayer?**: `number`

#### layers

> **layers**: `number`[]

#### width

> **width**: `number`

#### onBegin()?

> `optional` **onBegin**(): `void`

##### Returns

`void`

#### onEnd()?

> `optional` **onEnd**(): `void`

##### Returns

`void`

***

### shore

> **shore**: `object`

#### bankFilm

> **bankFilm**: (`shader`, `world`) => `void`

##### Parameters

| Parameter | Type | Default value |
| ------ | ------ | ------ |
| `shader` | `WebGLProgramParametersWithUniforms` | `undefined` |
| `world?` | `boolean` | `false` |

##### Returns

`void`

#### contacts

> **contacts**: `object`

##### contacts.addObstacle

> **addObstacle**: (`input`, `opts?`) => `object`

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `input` | `Mesh`\<`BufferGeometry`\<`NormalBufferAttributes`, `BufferGeometryEventMap`\>, `Material`\<`MaterialEventMap`\> \| `Material`\<`MaterialEventMap`\>[], `Object3DEventMap`\> \| \{ `radius`: `number`; `x`: `number`; `z`: `number`; \} |
| `opts?` | \{ `foam?`: `number`; \} |
| `opts.foam?` | `number` |

###### Returns

`object`

###### remove()

> **remove**(): `void`

###### Returns

`void`

##### contacts.contactUniforms

> **contactUniforms**: `object`

##### contacts.contactUniforms.contactOrigin

> **contactOrigin**: `object`

##### contacts.contactUniforms.contactOrigin.value

> **value**: `Vector2` = `origin`

##### contacts.contactUniforms.tContact

> **tContact**: `object`

##### contacts.contactUniforms.tContact.value

> **value**: `DataTexture` = `texture`

##### contacts.dispose

> **dispose**: () => `void`

###### Returns

`void`

##### contacts.obstacles

> **obstacles**: `ReadonlySet`\<\{ `radius`: `number`; `x`: `number`; `z`: `number`; \}\>

##### contacts.setFoam

> **setFoam**: (`r`, `s`, `surf`) => `void`

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `r` | `number` |
| `s` | `number` |
| `surf` | `number` |

###### Returns

`void`

##### contacts.stamps

> **stamps**: \[`number`, `number`, `number`\][]

##### contacts.updateContacts

> **updateContacts**: (`x`, `z`, `built`, `dynamic`) => `void`

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `x` | `number` |
| `z` | `number` |
| `built` | `number` |
| `dynamic` | (`stamp`) => `void` |

###### Returns

`void`

#### filmUniforms

> **filmUniforms**: `Record`\<`string`, `IUniform`\<`any`\>\>

#### shoreUniforms

> **shoreUniforms**: `object`

##### shoreUniforms.foamRect

> **foamRect**: `object`

##### shoreUniforms.foamRect.value

> **value**: `Vector4`

##### shoreUniforms.shoreCycle

> **shoreCycle**: `object`

##### shoreUniforms.shoreCycle.value

> **value**: `Vector4`

##### shoreUniforms.shoreLight

> **shoreLight**: `object`

##### shoreUniforms.shoreLight.value

> **value**: `Color`

##### shoreUniforms.shoreRect

> **shoreRect**: `object`

##### shoreUniforms.shoreRect.value

> **value**: `Vector4`

##### shoreUniforms.shoreStrength

> **shoreStrength**: `object`

##### shoreUniforms.shoreStrength.value

> **value**: `number` = `1`

##### shoreUniforms.tFoamMap

> **tFoamMap**: `object`

##### shoreUniforms.tFoamMap.value

> **value**: `Texture`\<`unknown`, `TextureEventMap`\> \| `null`

##### shoreUniforms.tLace

> **tLace**: `object`

##### shoreUniforms.tLace.value

> **value**: `Texture`\<`unknown`, `TextureEventMap`\> \| `null`

##### shoreUniforms.tShore

> **tShore**: `object`

##### shoreUniforms.tShore.value

> **value**: `DataTexture` \| `null`

***

### sources

> **sources**: [`WakeSources`](../classes/WakeSources.md)

***

### walls?

> `optional` **walls?**: `WallSet`
