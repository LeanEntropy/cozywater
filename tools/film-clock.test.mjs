import { expect, test } from "vitest";
import { FilmClock } from "../examples/demos/tarn/clock.ts";

test("the same 60 simulation ticks at different presentation rates", () => {
  const run = (hz) => {
    const ticks = [];
    const clock = new FilmClock((dt, frame) => ticks.push([dt, frame]));
    for (let i = 0; i <= hz; i++) clock.advance((i * 1000) / hz);
    return ticks;
  };
  const expected = Array.from({ length: 60 }, (_, i) => [1 / 60, i + 1]);
  for (const hz of [24, 30, 60, 120, 144]) expect(run(hz)).toEqual(expected);
});

test("manual stepping ignores wall time", () => {
  const ticks = [];
  const clock = new FilmClock((dt, frame) => ticks.push([dt, frame]));
  clock.step();
  clock.step();
  expect(ticks).toEqual([
    [1 / 60, 1],
    [1 / 60, 2],
  ]);
});
