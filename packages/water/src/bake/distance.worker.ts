import { type DistanceJob, distanceJob } from "./sources.js";

self.onmessage = ({ data }: MessageEvent<DistanceJob>) => {
  const field = distanceJob(data);
  self.postMessage(field, { transfer: [field.buffer] });
};
