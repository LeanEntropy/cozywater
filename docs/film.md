# Rendering the Tarn to Tide film

The film is cut from the film mode of the three flagship demos (`examples/demos/tarn/lake`, `shallows` and `beach`). Every pixel is rendered by the demos running cozywater; afterwards only crossfades, title cards and fades are added.

## Requirements

- Google Chrome (Playwright drives it with `channel: "chrome"`, headed, WebGPU);
- `ffmpeg` and `ffprobe` on the `PATH` (or `--ffmpeg=<path>`);
- a discrete GPU is preferred. The tool passes `--force_high_performance_gpu`, so on a hybrid laptop Chrome uses the NVIDIA GPU rather than the integrated one.

## Capture the three clips

```sh
node tools/film.mjs capture --out=film-out            # all three, in story order
node tools/film.mjs capture beach --out=film-out      # one clip
```

The tool starts its own Vite server for `examples/` with HMR and file watching turned off, so an edit elsewhere in the repo cannot reload the page mid-film. It opens each demo with `?film&fixed&probe&clean&quality=ultra` in a 1920×1080 CSS viewport at device scale 1:

- `?film` plays the scripted camera and duck route;
- `?fixed` stops the real-time loop, and `window.demo.step()` advances the `FilmClock` by exactly one 1/60 s frame and draws it;
- `?clean` hides the title panel and quality badge.

Each clip gets a fresh browser, so nothing an earlier scene left on the GPU can leak in. After each step the page waits for the GPU queue to drain and for any ripple readback to land, then two animation frames, then the compositor frame is captured as PNG and piped straight into ffmpeg (H.264, CRF 16, yuv420p, `+faststart`, 60 fps). No frame sequence is written to disk. Wall-clock speed does not matter: an Ultra frame takes 0.3 to 0.6 s on a T1200 laptop. On a scaled Windows display the capture is the native 2400×1350 Ultra canvas, which ffmpeg downsamples to 1920×1080 with Lanczos.

A clip ends when its camera has stayed still for its hold (1.5 s for the lake, 3 s for the shallows, 5.5 s for the beach, which carries the end card). `--frames=<n>` stops earlier.

Each clip writes:

- `tarn-<n>-<scene>.mp4`;
- `tarn-<n>-<scene>.json` with the frame count, GPU, render time and the frames where the scene title changes;
- a review PNG every 60 frames (`--review=<n>`).

Other options: `--quality=low|medium|high|ultra`, `--renderer=webgl2`, `--hold=<frames>`, `--keep=<frame,...>` to keep specific PNGs, `--base=<url>` to use a running server instead.

On the T1200 laptop (2026-12-19, Ultra, WebGPU) a frame took 0.3 to 0.6 s: the lake (2193 frames) took 18 min, the shallows (761) 5 min and the beach (1789) 12 min.

## Cut the main film and the teaser

```sh
node tools/film.mjs cut --out=film-out
```

- `cozywater-tarn-to-tide.mp4`: the three clips with 0.8 s crossfades (`--fade=<s>`), the opening "cozywater" title, a lower-third card for each scene as its title changes in the demo, and the end card over the darkened dusk;
- `cozywater-teaser.mp4`: about 15 s of picked moments. Pass `--teaser='[["tarn-1-lake",2,3.2],...]'` (clip, start second, length) to choose other shots.

The cards are HTML rendered by Playwright to transparent PNGs, then laid over the footage by ffmpeg. The film is silent; mux a CC0 track in afterwards with ffmpeg if wanted.

## Determinism check

```sh
node tools/film.mjs capture lake --frames=120 --hash --no-video --out=a
node tools/film.mjs capture lake --frames=120 --hash --no-video --out=b
```

Compare `a/tarn-1-lake.hashes.json` with `b/tarn-1-lake.hashes.json`. On 2026-12-19 the lake (90 frames) and the shallows (680 frames) repeated bit for bit. The beach repeats its simulation exactly, but 8 to 17 % of its frames differ from run to run in a handful of pixels by one 8-bit level (PSNR about 113 dB), GPU rasterisation noise that never accumulates and cannot be seen.
