// Shared by the demos (?hardware, ?gpu=<name>) and the hardware tools (--gpu=<name>).
const software = /swiftshader|llvmpipe|softpipe|basic render|software/i;

export function expectedGpu(argv: string[]) {
  const given = argv.filter((arg) => /^--gpu(=|$)/.test(arg));
  if (!given.length) return undefined;
  const name = given[0].slice("--gpu=".length).trim();
  if (given.length > 1 || !name) throw Error('Use one --gpu=<name>, such as --gpu="RTX 3070"');
  return name;
}

// The name is matched as literal whole words. Without one the adapter must be an NVIDIA T1200.
export function checkGpu(actual: string, expected?: string | null) {
  const name = expected?.trim();
  if (name === "") throw Error(`Empty expected GPU name, got ${actual}`);
  if (software.test(actual)) throw Error(`Expected a hardware GPU, got software ${actual}`);
  // Leave out the ANGLE wrapper, which would match on every machine.
  const device = actual.replace(/^ANGLE \(/, "").replace(/ Direct3D.*$/, "");
  const literal = name?.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = literal ? `(?<![a-z0-9])${literal}(?![a-z0-9])` : "NVIDIA.*T1200";
  if (!new RegExp(pattern, "i").test(device))
    throw Error(
      `Expected GPU ${name ?? "NVIDIA T1200"}, got ${actual}. Name another with --gpu=<name> or ?gpu=<name>`,
    );
}

// WebGPU reports only a vendor. It must belong to the adapter already checked by name.
export function checkVendor(vendor: string | undefined, gpu: string) {
  if (!vendor || !gpu.toLowerCase().includes(vendor.toLowerCase()))
    throw Error(`Expected WebGPU on ${gpu}, got vendor ${vendor || "unknown"}`);
}
