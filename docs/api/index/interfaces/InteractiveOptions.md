[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / InteractiveOptions

# Interface: InteractiveOptions

## Properties

### buoyancy?

> `optional` **buoyancy?**: `boolean`

Asynchronously include nearby ripple heights in CPU probes. Default false.

***

### follow

> **follow**: () => [`WaterPoint`](WaterPoint.md)

World-space centre, sampled once per update.

#### Returns

[`WaterPoint`](WaterPoint.md)

***

### resolution?

> `optional` **resolution?**: `number`

Even grid width in texels. Overrides the tier default.

***

### size?

> `optional` **size?**: `number`

Patch width in metres. Defaults to 30.
