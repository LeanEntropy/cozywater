[**CozyWater**](../../README.md)

***

[CozyWater](../../README.md) / [index](../README.md) / FoamTrailOptions

# Interface: FoamTrailOptions

What a wake source can set about its foam trail. Every field is optional.

## Properties

### fullSpeed?

> `optional` **fullSpeed?**: `number`

Speed (m/s) from which the foam has its full strength. Must be above `startSpeed`.
Default 4.4.

***

### lifetime?

> `optional` **lifetime?**: `number`

Seconds until the foam is gone, 0.5 to 8. It breaks up over the same share of its life, and
the trail gets longer with it. Default 2.25.

***

### startSpeed?

> `optional` **startSpeed?**: `number`

Speed through the water (m/s) at which the foam begins to show. Slower boats leave none.
Default 1.8.

***

### strength?

> `optional` **strength?**: `number`

How white the foam gets, 0 to 1. Multiplies the wake source's own strength. Default 1.
