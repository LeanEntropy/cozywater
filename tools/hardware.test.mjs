import { expect, test } from "vitest";
import { checkGpu, checkVendor, expectedGpu } from "../examples/hardware.ts";

const angle = (name) => `ANGLE (${name} (0x0000249D) Direct3D11 vs_5_0 ps_5_0, D3D11)`;
const t1200 = angle("NVIDIA, NVIDIA T1200 Laptop GPU");
const rtx = angle("NVIDIA, NVIDIA GeForce RTX 3070 Laptop GPU");
const amd = angle("AMD, AMD Radeon(TM) Graphics");
const swiftshader =
  "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)";
const warp = angle("Microsoft, Microsoft Basic Render Driver");

test("the default accepts only the T1200", () => {
  checkGpu(t1200);
  checkGpu(t1200, null);
  for (const gpu of [rtx, amd, swiftshader, warp, "unknown"])
    expect(() => checkGpu(gpu)).toThrow(gpu);
});

test("a named adapter replaces the default", () => {
  for (const name of ["RTX 3070", "3070", "nvidia geforce rtx 3070"]) checkGpu(rtx, name);
  checkGpu(amd, "Radeon(TM)");
  expect(() => checkGpu(t1200, "RTX 3070")).toThrow("Expected GPU RTX 3070, got ANGLE");
});

test("partial words, patterns, wrappers and empty names fail", () => {
  for (const name of ["", " ", "307", "RTX 30", ".*", "RTX.3070", "|", "ANGLE", "D3D11"])
    expect(() => checkGpu(rtx, name)).toThrow(rtx);
});

test("software renderers fail even when named", () => {
  expect(() => checkGpu(swiftshader, "SwiftShader")).toThrow("got software");
  expect(() => checkGpu(warp, "Microsoft Basic Render Driver")).toThrow("got software");
});

test("the WebGPU vendor must match the checked adapter", () => {
  checkVendor("nvidia", rtx);
  checkVendor("amd", amd);
  for (const vendor of [undefined, "", "amd", "google"])
    expect(() => checkVendor(vendor, rtx)).toThrow(rtx);
});

test("the flag needs exactly one value", () => {
  expect(expectedGpu(["--webgpu"])).toBeUndefined();
  expect(expectedGpu(["--gpu=RTX 3070"])).toBe("RTX 3070");
  for (const argv of [["--gpu"], ["--gpu="], ["--gpu= "], ["--gpu=a", "--gpu=b"]])
    expect(() => expectedGpu(argv)).toThrow("--gpu=<name>");
});
