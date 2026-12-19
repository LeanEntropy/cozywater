import * as T from "three";

export interface Hints {
  free: string;
  film: string;
}

// Two modes per scene. Free (default): the player paddles anywhere with
// W/S/A/D and looks around with the right mouse. Film (`?film` or the
// "Play film" button): the fixed route and camera choreography play on
// their own and every vessel and camera input is ignored. Esc or
// "Stop film" hands control back where the film is.
export function sceneControls(initial: Hints) {
  const found = document.querySelector<HTMLButtonElement>("#film"),
    paragraph = document.querySelector("aside p");
  if (!found || !paragraph) throw Error("Missing scene controls");
  const button: HTMLButtonElement = found,
    hint: Element = paragraph;
  let yaw = 0,
    tilt = 0;
  const canvas = document.querySelector("canvas");
  const params = new URLSearchParams(location.search);
  let film = params.has("film");
  let hints = initial;
  const listeners: ((film: boolean) => void)[] = [];
  const keys = new Set<string>();
  const link = document.querySelector<HTMLAnchorElement>("#continue");
  const next = link && new URL(link.href);
  if (next) {
    if (params.get("renderer") === "webgl2") next.searchParams.set("renderer", "webgl2");
    if (params.has("probe")) next.searchParams.set("probe", "");
    const quality = params.get("quality");
    if (quality) next.searchParams.set("quality", quality);
  }
  function show() {
    button.textContent = film ? "Stop film" : "▶ Play film";
    button.setAttribute("aria-pressed", String(film));
    hint.innerHTML = film ? hints.film : hints.free;
    if (link && next) {
      // The film carries on into the next scene; free play does not.
      if (film) next.searchParams.set("film", "");
      else next.searchParams.delete("film");
      link.href = next.href;
      link.hidden = false;
    }
  }
  function setFilm(on: boolean) {
    if (on === film) return;
    film = on;
    keys.clear();
    yaw = tilt = 0;
    if (on && document.pointerLockElement) document.exitPointerLock();
    show();
    for (const listener of listeners) listener(on);
  }
  show();
  button.onclick = () => {
    setFilm(!film);
    button.blur();
  };
  canvas?.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas?.addEventListener("pointerdown", (e) => {
    if (e.button === 2 && !film) void canvas.requestPointerLock().catch(() => {});
  });
  window.addEventListener("pointerup", (e) => {
    if (e.button === 2 && document.pointerLockElement === canvas) document.exitPointerLock();
  });
  window.addEventListener("mousemove", (e) => {
    if (film || !canvas || document.pointerLockElement !== canvas) return;
    yaw = T.MathUtils.euclideanModulo(yaw - e.movementX * 0.0035 + Math.PI, 2 * Math.PI) - Math.PI;
    tilt = T.MathUtils.clamp(tilt + e.movementY * 0.003, -0.4, 0.75);
  });
  window.addEventListener("keydown", (e) => {
    if (e.code === "Escape" && film) setFilm(false);
    if (film) return;
    if (e.code === "KeyC") yaw = tilt = 0;
    if (["KeyW", "KeyA", "KeyS", "KeyD"].includes(e.code)) keys.add(e.code);
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => keys.clear());
  const axis = (a: string, b: string) => Number(keys.has(a)) - Number(keys.has(b));

  return {
    hint,
    film: () => film,
    setFilm,
    onFilm: (listener: (film: boolean) => void) => listeners.push(listener),
    // Change the hint text for both modes, e.g. when the story moves on.
    say(next: Hints) {
      if (next.free === hints.free && next.film === hints.film) return;
      hints = next;
      hint.innerHTML = film ? hints.film : hints.free;
    },
    read: () =>
      film
        ? { film, yaw: 0, tilt: 0, forward: 0, turn: 0 }
        : { film, yaw, tilt, forward: axis("KeyW", "KeyS"), turn: axis("KeyD", "KeyA") },
  };
}
