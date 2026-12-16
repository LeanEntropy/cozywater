[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [bake](../README.md) / loadWaterMaps

# Function: loadWaterMaps()

> **loadWaterMaps**(`rect`, `options?`): `Promise`\<\{ `cpu`: [`WaterMapCPU`](../classes/WaterMapCPU.md); `shore`: `DataTexture`; `tex`: `DataTexture`; `dispose`(): `void`; \}\>

Float SDF values are metres, bytes span range. Positive values are wet.
Without a separate bottom, use signed distance as a 1:1 shelf depth.

## Parameters

| Parameter | Type |
| ------ | ------ |
| `rect` | [`MapRect`](../../index/interfaces/MapRect.md) |
| `options?` | [`BakeOptions`](../interfaces/BakeOptions.md) |

## Returns

`Promise`\<\{ `cpu`: [`WaterMapCPU`](../classes/WaterMapCPU.md); `shore`: `DataTexture`; `tex`: `DataTexture`; `dispose`(): `void`; \}\>
