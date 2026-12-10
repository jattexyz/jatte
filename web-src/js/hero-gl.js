// The hero painting as sharp parallax LAYERS cut from the original pixels (scripts/layers.py). WebGL draws each layer
// as one textured quad at native resolution (mipmapped, no resampling into dots, no blur). Only the river is alive:
// the two back layers (hero + close-up) run a water shader masked to the river, with a slow idle shimmer and a
// pointer ripple that heals. Everything else moves only by layer parallax (pointer) and the scroll camera.
// Scroll: the camera dollies into the woman's hand (layers separate in depth), crossfades to the close-up layers
// before the hero is upscaled past ~1.5x, keeps zooming on the coin, the coin glints, then the stage fades to paper.
// Render on demand, 30 fps cap (15 fps after 20 s idle), paused off-screen and in hidden tabs.
import { WebGLRenderer, Scene, OrthographicCamera, Mesh, PlaneGeometry, ShaderMaterial, Texture, Vector2, Vector3, Vector4, LinearSRGBColorSpace, NoColorSpace, LinearMipmapLinearFilter, LinearFilter, ClampToEdgeWrapping, NormalBlending } from "three";
import { GEO, P0, heroBox, closeRect, COIN } from "./hero-geo.js";

const TRAIL = 12;
const PAPER = [0xf1 / 255, 0xef / 255, 0xe6 / 255];

const vert = /* glsl */ `
uniform vec4 uRect;   // screen px: x, y (top), w, h
uniform vec2 uView;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec2 p = vec2(uRect.x + uv.x * uRect.z, uRect.y + (1.0 - uv.y) * uRect.w);
  gl_Position = vec4(p.x / uView.x * 2.0 - 1.0, 1.0 - p.y / uView.y * 2.0, 0.0, 1.0);
}`;

// shared: edge fade toward the paper (only while the painting is letterboxed) and layer opacity
const common = /* glsl */ `
uniform sampler2D uMap;
uniform vec4 uRect, uBox;  // uBox: the layer's box inside its painting (uv, y down)
uniform vec2 uView;
uniform float uAlpha, uEdge, uFeather;
varying vec2 vUv;
float paintY() { return uBox.y + (1.0 - vUv.y) * uBox.w; }
float paintX() { return uBox.x + vUv.x * uBox.z; }
float edgeFade() {
  float y = paintY();
  float e = smoothstep(0.0, 0.07, y) * smoothstep(1.0, 0.93, y);
  return mix(1.0, e, uEdge);
}
float feather() {  // soft edges for the close-up while it is smaller than the screen (close-up uv)
  float x = paintX(), y = paintY();
  float f = smoothstep(0.0, 0.14, x) * smoothstep(1.0, 0.86, x) * smoothstep(0.0, 0.16, y) * smoothstep(1.0, 0.84, y);
  return mix(1.0, f, uFeather);
}`;

const fragLayer = /* glsl */ `
${common}
uniform float uGlint;  // close-up hand only: a light sweep over the coin
uniform vec3 uCoin;    // coin centre (layer uv, y up) + radius in layer width units
void main() {
  vec4 c = texture2D(uMap, vUv);
  if (uGlint > 0.0) {
    vec2 d = (vUv - uCoin.xy) * vec2(1.0, uRect.w / uRect.z);
    float inCoin = 1.0 - smoothstep(uCoin.z * 0.92, uCoin.z, length(d));
    float s = (d.x + d.y) / uCoin.z;                       // diagonal coordinate across the coin
    float band = exp(-pow((s - mix(-1.6, 1.6, uGlint)) * 2.6, 2.0));
    c.rgb += vec3(1.0, 0.93, 0.74) * band * inCoin * 0.55 * sin(uGlint * 3.14159);
  }
  float a = c.a * uAlpha * edgeFade() * feather();
  if (a < 0.003) discard;
  gl_FragColor = vec4(c.rgb, a);
}`;

const fragWater = /* glsl */ `
${common}
uniform sampler2D uWater;
uniform float uTime, uIdle, uDpr;
uniform vec4 uTrail[${TRAIL}];  // screen px x, y, strength, age (s)
void main() {
  vec2 fc = vec2(gl_FragCoord.x, uView.y * uDpr - gl_FragCoord.y) / uDpr;  // screen css px, y down
  float w = texture2D(uWater, vUv).r;
  vec2 off = vec2(0.0);
  float shade = 0.0;
  if (w > 0.002) {
    // idle: a slow horizontal shimmer along the paint rows, a little vertical breathing
    float t = uTime;
    vec2 sp = vec2(paintX(), paintY()) * vec2(1400.0, 600.0);
    off += vec2(sin(sp.y * 0.21 + t * 1.25 + sin(sp.x * 0.013 + t * 0.4) * 2.0) * 1.3,
                sin(sp.x * 0.05 + t * 0.9) * 0.35) * uIdle;
    shade += sin(sp.y * 0.33 - t * 1.7 + sp.x * 0.004) * 0.012 * uIdle;
    // pointer: expanding rings that heal
    for (int i = 0; i < ${TRAIL}; i++) {
      vec4 tr = uTrail[i];
      if (tr.z < 0.003) continue;
      vec2 d = fc - tr.xy;
      float r = length(d) + 0.001;
      float front = tr.w * 260.0;
      float ring = exp(-pow((r - front) / 46.0, 2.0)) + exp(-r * r / (2.0 * 38.0 * 38.0)) * 0.6;
      float wave = sin(r * 0.085 - tr.w * 9.0) * ring * tr.z;
      off += d / r * wave * 9.0;
      shade += wave * 0.035;
    }
    off *= w;
    shade *= w;
  }
  vec2 uv = vUv + vec2(off.x / uRect.z, -off.y / uRect.w);
  vec4 c = texture2D(uMap, uv);
  c.rgb *= 1.0 + shade;
  float a = c.a * uAlpha * edgeFade() * feather();
  gl_FragColor = vec4(c.rgb, a);
}`;

// decoded off the main thread, flipped, straight alpha
async function loadTex(url) {
  const blob = await fetch(url).then((r) => { if (!r.ok) throw new Error(url + " " + r.status); return r.blob(); });
  const bmp = await createImageBitmap(blob, { imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" });
  const t = new Texture(bmp);
  t.flipY = false; t.premultiplyAlpha = false; t.colorSpace = NoColorSpace;
  t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true;
  t.wrapS = t.wrapT = ClampToEdgeWrapping; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
const breathe = () => (globalThis.scheduler?.yield ? scheduler.yield() : new Promise((r) => setTimeout(r, 0)));

const lerp = (a, b, t) => a + (b - a) * t;
const band = (p, a, b) => Math.min(1, Math.max(0, (p - a) / (b - a)));
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

// layer table: depth = pointer parallax in px, k = how fast the layer grows with the camera zoom (1 = the hand's plane)
const LAYERS = [
  { id: "hero-back", set: "hero", box: "back", depth: 2, k: 0.84, water: "hero-water.png" },
  { id: "hero-grass", set: "hero", box: "grass", depth: 5, k: 1.1 },
  { id: "hero-left", set: "hero", box: "left", depth: 8, k: 1.2 },
  { id: "hero-right", set: "hero", box: "right", depth: 12, k: 1.0 },
  { id: "close-back", set: "close", box: "back", depth: 4, k: 1.0, water: "close-water.png" },
  { id: "close-hand", set: "close", box: "hand", depth: 10, k: 1.0, coin: true },
];

export async function startHero({ canvas, stage, onFrame }) {
  const texs = [];
  for (const l of LAYERS) {
    texs.push(await loadTex(`/img/layers/${l.id}.webp`));
    if (l.water) texs.push(await loadTex(`/img/layers/${l.water}`));
  }
  await breathe();
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.setClearColor(0xf1efe6, 1);
  // native sharpness: never render below the device pixel ratio (capped at 2)
  let dpr = Math.min(devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, -1, 1);
  const geo = new PlaneGeometry(1, 1);
  const view = new Vector2(1, 1);
  const trail = Array.from({ length: TRAIL }, () => new Vector4(0, 0, 0, 0));
  const shared = { uView: { value: view }, uEdge: { value: 1 }, uTime: { value: 0 }, uIdle: { value: 1 }, uDpr: { value: dpr }, uTrail: { value: trail } };
  let ti = 0;
  const meshes = LAYERS.map((l, i) => {
    const map = texs[ti++];
    const water = l.water ? texs[ti++] : null;
    const box = l.set === "hero" ? GEO.hero.layers[l.box] : GEO.close.layers[l.box];
    const u = {
      ...shared, uMap: { value: map }, uRect: { value: new Vector4() }, uBox: { value: new Vector4(...box) },
      uAlpha: { value: 1 }, uFeather: { value: 0 }, uGlint: { value: 0 },
      uCoin: { value: new Vector3((COIN.close[0] - box[0]) / box[2], 1 - (COIN.close[1] - box[1]) / box[3], COIN.closeR / box[2]) },
    };
    if (water) u.uWater = { value: water };
    const m = new Mesh(geo, new ShaderMaterial({ vertexShader: vert, fragmentShader: water ? fragWater : fragLayer, uniforms: u, transparent: true, depthTest: false, depthWrite: false, blending: NormalBlending }));
    m.frustumCulled = false; m.renderOrder = i;
    m.userData = { ...l, box };
    scene.add(m);
    return m;
  });

  let W = 1, H = 1;
  function size() {
    const r = stage.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
    renderer.setSize(W, H, false);
    view.set(W, H);
    place();
  }

  // ---------- camera ----------
  let progress = 0;
  const par = { x: 0, y: 0, tx: 0, ty: 0 };
  const state = { z: 1, cx: 0.5, cy: 0.5, heroA: 1, closeA: 0, handA: 0, feather: 1, glint: 0, out: 0, lift: 0 };
  function camPath(p) {
    const p0 = P0(W, H);
    const pw = p0, ph = p0 / GEO.hero.aspect;
    const rect = closeRect();
    const rc = [rect[0] + rect[2] / 2, rect[1] + rect[3] / 2];
    const zFill = (W * 1.04) / (rect[2] * pw);                 // close-up as wide as the screen
    const zFillH = (H * 1.04) / (rect[3] * ph);
    const zFull = Math.max(zFill, zFillH);
    const dprEff = Math.min(dpr, 1.5);
    // crossfade before the hero texture is upscaled past 1.5x (with a floor so the dolly still reads on hi-dpi)
    const zSwap = Math.min(zFull * 0.6, Math.max(1.8, (1.5 * GEO.hero.w) / (pw * dprEff)));
    const a = ease(band(p, 0.05, 0.5));                         // dolly in, to the close-up filling the screen
    const b = ease(band(p, 0.5, 0.7));                          // keep going, toward the coin
    let z = Math.exp(lerp(0, Math.log(zFull), a));
    let cx = lerp(0.5, rc[0], ease(band(p, 0.05, 0.42))), cy = lerp(0.5, rc[1], ease(band(p, 0.05, 0.42)));
    if (b > 0) { z = zFull * Math.exp(lerp(0, Math.log(1.75), b)); cx = lerp(rc[0], lerp(rc[0], COIN.hero[0], 0.7), b); cy = lerp(rc[1], COIN.hero[1], b * 0.6); }
    // keep the view inside the painting while wide
    const hw = W / (pw * z) / 2, hh = H / (ph * z) / 2;
    if (hw < 0.5) cx = Math.min(1 - hw, Math.max(hw, cx));
    if (hh < 0.5) cy = Math.min(1 - hh, Math.max(hh, cy));
    const zl = Math.log(z);
    state.z = z; state.cx = cx; state.cy = cy;
    // the hand crossfades over the painted hand first; its background follows, then the hero gives way to paper
    state.handA = band(zl, Math.log(zSwap * 0.8), Math.log(zSwap * 1.15));
    state.closeA = band(zl, Math.log(zSwap * 0.95), Math.log(zSwap * 1.5));
    state.heroA = 1 - band(zl, Math.log(zSwap * 1.05), Math.log(Math.max(zSwap * 1.6, zFull * 0.92)));
    state.feather = 1 - band(zl, Math.log(zFull * 0.88), Math.log(zFull));
    state.glint = band(p, 0.71, 0.8);
    state.out = ease(band(p, 0.8, 0.88));
    state.lift = state.out;
  }

  function place() {
    camPath(progress);
    const pw = P0(W, H), ph = pw / GEO.hero.aspect;
    const rect = closeRect();
    const { z, cx, cy } = state;
    const fade = 1 - state.out;
    for (const m of meshes) {
      const l = m.userData, u = m.material.uniforms;
      const zl = Math.pow(z, l.k);
      let bx, by, bw, bh;
      if (l.set === "hero") { [bx, by, bw, bh] = l.box; }
      else { bx = rect[0] + l.box[0] * rect[2]; by = rect[1] + l.box[1] * rect[3]; bw = l.box[2] * rect[2]; bh = l.box[3] * rect[3]; }
      const x = W / 2 + (bx - cx) * pw * zl - par.x * l.depth;
      const y = H / 2 + (by - cy) * ph * zl - par.y * l.depth - state.lift * 60;
      u.uRect.value.set(x, y, bw * pw * zl, bh * ph * zl);
      const a = l.set === "hero" ? state.heroA : l.coin ? state.handA : state.closeA;
      u.uAlpha.value = a * fade;
      u.uFeather.value = l.set === "close" ? state.feather : 0;
      u.uGlint.value = l.coin ? state.glint : 0;
      m.visible = u.uAlpha.value > 0.002;
    }
    shared.uEdge.value = 1 - band(Math.log(z), 0, Math.log(1.25));
    dirty = true;
  }

  // ---------- pointer ----------
  let head = 0, lastInput = performance.now(), lastPt = null;
  const fine = matchMedia("(pointer: fine)").matches;
  function ripple(x, y, s) {
    trail[head].set(x, y, s, 0);
    head = (head + 1) % TRAIL;
    lastInput = performance.now();
    wake();
  }
  const onMove = (e) => {
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    par.tx = (x / W - 0.5) * 2; par.ty = (y / H - 0.5) * 2;
    lastInput = performance.now();
    if (!lastPt || Math.hypot(x - lastPt[0], y - lastPt[1]) > 70) { lastPt = [x, y]; ripple(x, y, 1); }
    wake();
  };
  const onDown = (e) => { const r = canvas.getBoundingClientRect(); ripple(e.clientX - r.left, e.clientY - r.top, 0.8); };
  if (fine) stage.addEventListener("pointermove", onMove, { passive: true });
  stage.addEventListener("pointerdown", onDown, { passive: true });
  stage.addEventListener("pointerleave", () => { par.tx = 0; par.ty = 0; wake(); }, { passive: true });

  // ---------- loop: render on demand ----------
  const idleStop = true; // after 2 min without input the river stops shimmering (saves the GPU on an idle tab)
  let dirty = true, running = false, visible = true, raf = 0, lastFrame = 0, t0 = performance.now();
  function step(dt) {
    let busy = false;
    for (const tr of trail) if (tr.z > 0) { tr.w += dt; tr.z = Math.max(0, tr.z - dt * 0.75); busy = true; }
    const k = 1 - Math.pow(0.002, dt);  // ~ eased follow, frame-rate independent
    const dx = par.tx - par.x, dy = par.ty - par.y;
    if (Math.abs(dx) > 0.0005 || Math.abs(dy) > 0.0005) { par.x += dx * k * 0.5; par.y += dy * k * 0.5; busy = true; place(); }
    return busy;
  }
  function frame(now) {
    raf = 0;
    if (!visible || document.hidden) { running = false; return; }
    const waterOn = (state.heroA > 0.01 || state.closeA > 0.01) && state.out < 0.99 && (now - lastInput < 120000 || !idleStop);
    const fps = now - lastInput > 20000 ? 15 : 30;
    if (now - lastFrame >= 1000 / fps - 2) {
      const dt = Math.min(0.1, (now - lastFrame) / 1000);
      lastFrame = now;
      const busy = step(dt);
      if (dirty || busy || waterOn) {
        shared.uTime.value = (now - t0) / 1000;
        renderer.render(scene, camera);
        dirty = false;
        onFrame?.();
      }
      if (!waterOn && !busy && !dirty) { running = false; return; }
    }
    raf = requestAnimationFrame(frame);
  }
  function wake() { if (!running && visible && !document.hidden) { running = true; raf = requestAnimationFrame(frame); } }
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) { dirty = true; wake(); } }, { threshold: 0 });
  io.observe(stage);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { dirty = true; wake(); } });
  let rt = 0;
  const ro = new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { const b = stage.getBoundingClientRect(); if (Math.round(b.width) === W && Math.round(b.height) === H) return; size(); wake(); }, 120); });
  ro.observe(stage);

  size();
  // upload one texture per task so no single task stalls input
  for (const t of texs) { renderer.initTexture(t); await breathe(); }
  await renderer.compileAsync(scene, camera);
  await breathe();
  renderer.render(scene, camera);
  wake();
  return {
    setProgress(p) { progress = p; place(); wake(); },
    state,
    destroy() { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); renderer.dispose(); },
  };
}
