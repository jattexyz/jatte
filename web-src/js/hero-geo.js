// Geometry shared by the WebGL hero and the DOM layered still: layer boxes (from scripts/layers.py), the painting's
// on-screen width, the close-up's place inside the hero (coin on coin), the coin positions.
import L from "../img/layers/layers.json";

export const GEO = {
  hero: { ...L.hero, aspect: L.hero.w / L.hero.h },
  close: { ...L.close, aspect: L.close.w / L.close.h },
};
// coin centre in each painting (uv, y down) and its radius in close-up width units
export const COIN = { hero: [0.7287, 0.328], close: [0.224, 0.479], closeR: 0.046 };
const CLOSE_W = 0.115; // close-up width in hero widths: the two coins drawn at the same size

/** On-screen width of the whole painting in css px: shows a little more than "cover" so both figures stay in frame.
 * Same formula as the CSS (.scene width: max(100vw, 100dvh * aspect / 1.2)). */
export const P0 = (w, h) => Math.max(w, (h * GEO.hero.aspect) / 1.2);

/** The close-up's rectangle inside the hero painting, uv y down. */
export function closeRect() {
  const h = (CLOSE_W * GEO.hero.aspect) / GEO.close.aspect;
  return [COIN.hero[0] - COIN.close[0] * CLOSE_W, COIN.hero[1] - COIN.close[1] * h, CLOSE_W, h];
}
export const heroBox = (id) => GEO.hero.layers[id];
