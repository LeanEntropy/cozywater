# Contributing

Use Node 24 and npm. Run \`npm ci\`, \`npm run build\`, then \`npm test\` from the root.
The tests import the built ESM entry points. Run \`npm run parity\` for WebGL2 numeric checks in Chrome.

Keep the engine independent of host applications. Supply original procedural assets or document CC0 provenance in NOTICE.
Add a changeset for API or rendering changes. For local integration run \`node tools/vendor-to.mjs <prototype>\` from the root. This updates the consuming npm project's vendor directory, package manifest and lockfile.
