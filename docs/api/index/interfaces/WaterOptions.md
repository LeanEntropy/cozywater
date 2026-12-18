[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / WaterOptions

# Interface: WaterOptions

## Extends

- `HostOptions`

## Properties

### bounds

> **bounds**: [`MapRect`](MapRect.md) \| \{ `size`: `number`; \}

#### Inherited from

`HostOptions.bounds`

***

### camera

> **camera**: `PerspectiveCamera`

#### Inherited from

`HostOptions.camera`

***

### environment?

> `optional` **environment?**: `"auto"` \| `Partial`\<[`WaterEnv`](WaterEnv.md)\>

#### Inherited from

`HostOptions.environment`

***

### fogChunk?

> `optional` **fogChunk?**: `string`

***

### level?

> `optional` **level?**: `number`

#### Inherited from

`HostOptions.level`

***

### optics?

> `optional` **optics?**: `object`

Experimental WebGL2 optics. All features default to off.

#### bentRay?

> `optional` **bentRay?**: `boolean`

#### caustics?

> `optional` **caustics?**: `"jacobian"` \| `"tile"`

#### causticStrength?

> `optional` **causticStrength?**: `number`

Focused sunlight multiplier. Defaults to 1.

#### fineGlitter?

> `optional` **fineGlitter?**: `boolean`

#### lamps?

> `optional` **lamps?**: readonly `PointLight`[]

Local glints from unobstructed point lights above water. Fixed list, live transforms,
colour and intensity. Uses inverse-square falloff independent of diffuse light range.

#### spectral?

> `optional` **spectral?**: `boolean`

***

### preset?

> `optional` **preset?**: [`PresetInput`](../type-aliases/PresetInput.md)

#### Inherited from

`HostOptions.preset`

***

### quality?

> `optional` **quality?**: [`Tier`](../type-aliases/Tier.md) \| `Partial`\<[`QualitySettings`](QualitySettings.md)\>

#### Inherited from

`HostOptions.quality`

***

### reflection?

> `optional` **reflection?**: `false` \| \{ `detailLayer?`: `number`; `layers?`: `number`[]; `scale?`: `number`; `onBegin?`(): `void`; `onEnd?`(): `void`; \}

#### Inherited from

`HostOptions.reflection`

***

### renderer

> **renderer**: `WebGLRenderer`

***

### scene

> **scene**: `Scene`

#### Inherited from

`HostOptions.scene`

***

### shore?

> `optional` **shore?**: [`ShoreOptions`](ShoreOptions.md)

#### Inherited from

`HostOptions.shore`

***

### wake?

> `optional` **wake?**: `false` \| \{ `maxSources?`: `number`; `window?`: `number`; \}

#### Inherited from

`HostOptions.wake`
