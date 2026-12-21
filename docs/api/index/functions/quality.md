[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / quality

# Function: quality()

> **quality**(`input?`, `base?`): `object`

## Parameters

| Parameter | Type | Default value |
| ------ | ------ | ------ |
| `input?` | [`Tier`](../type-aliases/Tier.md) \| `Partial`\<[`QualitySettings`](../interfaces/QualitySettings.md)\> | `"medium"` |
| `base?` | [`QualitySettings`](../interfaces/QualitySettings.md) | `tiers.medium` |

## Returns

### contactFoam

> **contactFoam**: `boolean`

### density

> **density**: `1` \| `2`

### detail

> **detail**: `boolean`

### foamMap

> **foamMap**: `number`

Texels across the carried foam map, or 0 to draw the wash without one.

### full

> **full**: `boolean`

### grid

> **grid**: `number`

Segments around the surface grid. The spacing near the camera is 38.4 / grid metres,
which sets the shortest wind wave the mesh can carry.

### mirror

> **mirror**: `number`

### scale

> **scale**: `number`

### wake

> **wake**: `number`
