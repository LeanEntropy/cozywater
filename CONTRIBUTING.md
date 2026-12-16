# Contributing

Use Node 24 and npm. Run `npm ci`, `npm run build`, then `npm test` from the root. The tests import the built ESM entry points. Run `npm run parity` for WebGL2 numeric checks in Chrome.

Keep the engine independent of host applications. Supply original procedural assets or document CC0 provenance in NOTICE. Add a changeset for API or rendering changes.

## Documentation

Edit the guides in `docs/` and the introduction in `README.md`. Use `docs/demo-performance.md` for measurement updates. Run `npm run docs` to regenerate `docs/api/`, copy the report into the README and check local file links. Include generated changes in your pull request. Keep the TypeDoc inputs limited to the three public entry points.

## Local integration

Run `node tools/vendor-to.mjs <prototype>` from the root. This updates the consuming npm project's vendor directory, package manifest and lockfile. See [the adoption guide](docs/adoption.md).
