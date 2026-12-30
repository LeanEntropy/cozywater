[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [bake](../README.md) / DistanceJob

# Interface: DistanceJob

## Properties

### density

> **density**: `number`

***

### depth?

> `optional` **depth?**: `Float32Array`\<`ArrayBuffer`\>

Signed depth (m) of every sample. Places the waterline between the samples.

***

### field?

> `optional` **field?**: `boolean`

Return the finished field (shoreField, 4 bytes a sample) instead of the distance alone.

***

### mask

> **mask**: `Uint8Array`\<`ArrayBuffer`\>

***

### width

> **width**: `number`
