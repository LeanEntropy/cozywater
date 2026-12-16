[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / WaterOptions

# Interface: WaterOptions

## Properties

### bounds

> **bounds**: [`MapRect`](MapRect.md) \| \{ `size`: `number`; \}

***

### camera

> **camera**: `PerspectiveCamera`

***

### environment?

> `optional` **environment?**: `"auto"` \| `Partial`\<[`WaterEnv`](WaterEnv.md)\>

***

### fogChunk?

> `optional` **fogChunk?**: `string`

***

### level?

> `optional` **level?**: `number`

***

### preset?

> `optional` **preset?**: [`PresetInput`](../type-aliases/PresetInput.md)

***

### quality?

> `optional` **quality?**: [`Tier`](../type-aliases/Tier.md) \| `Partial`\<[`QualitySettings`](QualitySettings.md)\>

***

### reflection?

> `optional` **reflection?**: `false` \| \{ `detailLayer?`: `number`; `layers?`: `number`[]; `scale?`: `number`; `onBegin?`(): `void`; `onEnd?`(): `void`; \}

***

### renderer

> **renderer**: `WebGLRenderer`

***

### scene

> **scene**: `Scene`

***

### shore?

> `optional` **shore?**: [`ShoreOptions`](ShoreOptions.md)

***

### wake?

> `optional` **wake?**: `false` \| \{ `maxSources?`: `number`; `window?`: `number`; \}
