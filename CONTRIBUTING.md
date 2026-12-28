# Contributing

Use Node 24 and npm. Run `npm ci`, `npm run build`, then `npm test` from the root. The tests import the built ESM entry points. Run `npm run parity` for WebGL2 numeric checks in Chrome.

The windowed hardware checks (`smoke`, `bench`, `tools/wade.mjs` and `tools/interactive-smoke.mjs`) expect an NVIDIA T1200. On another machine, name its adapter: `npm run smoke -- "--gpu=RTX 3070"`, or `?gpu=RTX+3070` on a demo URL (the Tarn demos have no adapter check). The name matches literal whole words. Software renderers always fail. With `parity -- --webgpu`, the existing `--gpu` pattern must match the vendor too, such as `--gpu=nvidia`.

Keep the engine independent of host applications. Supply original procedural assets or document CC0 provenance in NOTICE. Add a changeset for API or rendering changes.

## Documentation

Edit the guides in `docs/` and the introduction in `README.md`. Use `docs/demo-performance.md` for measurement updates. Run `npm run docs` to regenerate `docs/api/`, copy the report into the README and check local file links. Include generated changes in your pull request. Keep the TypeDoc inputs limited to the three public entry points.

## Local integration

Run `node tools/vendor-to.mjs <prototype>` from the root. This updates the consuming npm project's vendor directory, package manifest and lockfile. See [the adoption guide](docs/adoption.md).

## Releases

Set the version in `packages/water/package.json` and the lockfile, update `CHANGELOG.md`, and merge to `main`. Once CI passes, publish a GitHub release with the tag `v<version>`. The [publish workflow](.github/workflows/publish.yml) checks the tag, builds, tests and publishes to npm. Prereleases are not sent to npm.
