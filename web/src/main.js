// Excelsior landing: one fixed stage, three sections switched by scroll (wheel / touch / keys / the scroll button).
// The robot is our own Blender model (blender/robot.py -> models/robot.glb) rendered live with three.js, so the head can track the
// cursor, the camera can fly between section poses and the face screen can switch between eyes, a blink and a quote glyph.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const Q = new URLSearchParams(location.search);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/* =================================================================== three.js stage */
const canvas = $("#gl");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
renderer.setClearColor(0x000000, 0);   // transparent: the grid lines and hero panels sit behind the robot
renderer.setPixelRatio(Math.min(Math.max(devicePixelRatio, 1.5), 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = Number(Q.get("exp") || 1.08);
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = null;
const pmrem = new THREE.PMREMGenerator(renderer);
// studio environment: big soft boxes (top, key side, rim strip) so the plastic gets clean, broad highlights
function studio() {
  const e = new THREE.Scene(); e.background = new THREE.Color("#050506");
  const box = (w, h, pos, look, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide })); m.position.set(...pos); m.lookAt(...look); e.add(m); };
  box(8, 8, [0, 9, 2], [0, 0, 0], 3.2);          // overhead softbox
  box(5, 7, [-8, 3, 6], [0, 1, 0], 2.6);         // key, front-left
  box(1.6, 9, [7, 3, -5], [0, 1, 0], 3.4);       // rim strip, back-right
  box(4, 4, [6, 1, 7], [0, 1, 0], .7);           // weak fill
  return e;
}
scene.environment = pmrem.fromScene(studio(), 0.02).texture;
scene.environmentIntensity = 0.85;
const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 100);

const key = new THREE.DirectionalLight("#fff6ef", 1.25); key.position.set(-4, 7, 6); scene.add(key);
key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.025;
Object.assign(key.shadow.camera, { left: -3, right: 3, top: 4.5, bottom: -1, near: 1, far: 20 }); key.shadow.camera.updateProjectionMatrix();
const rim = new THREE.DirectionalLight("#fff8f0", 1.1); rim.position.set(5, 4, -5); scene.add(rim);
const fill = new THREE.DirectionalLight("#fff7f0", 1.0); fill.position.set(4, 1, 5); scene.add(fill);
const under = new THREE.PointLight("#7a5cff", 0, 6, 2); under.position.set(0, 2.2, 1.4); scene.add(under);


/* ---------- face screen: a canvas the robot "draws" on ---------- */
// The face is a little state machine: a resting mode ("eyes" or "quote") plus one transition at a time
// (power-on, eyes -> quote, quote -> eyes, quote swap left/right, happy squint). Blinks and glances run underneath.
const SC = document.createElement("canvas"); SC.width = 640; SC.height = 516;
const sx = SC.getContext("2d");
const screenTex = new THREE.CanvasTexture(SC); screenTex.colorSpace = THREE.SRGBColorSpace; screenTex.anisotropy = 4; screenTex.flipY = false;
const face = { mode: "eyes", blink: 0, look: new THREE.Vector2(), anim: null, glyph: "check", glyphPrev: "check" };
const easeOutBack = (x) => { const c = 1.9; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function play(kind, dir = 1) {
  const dur = { power: 1.1, toQuote: .9, toEyes: .75, swap: .8, happy: 1.0 }[kind];
  face.anim = { kind, dir, t: 0, dur };
}
function eyes(scale = 1, open = 1, happy = 0) {
  const lx = face.look.x * 46, ly = -face.look.y * 34;
  for (const s of [-1, 1]) {
    const cx = s * 84 * Math.max(scale, .2) + lx, cy = ly, r = 54 * scale;
    if (happy > .5) {                                   // ^ ^
      sx.lineWidth = 16 * scale; sx.lineCap = "round"; sx.lineJoin = "round"; sx.strokeStyle = "#fff";
      sx.beginPath(); sx.moveTo(cx - r * .9, cy + r * .35); sx.lineTo(cx, cy - r * .45); sx.lineTo(cx + r * .9, cy + r * .35); sx.stroke();
    } else if (open < .16) { sx.beginPath(); sx.roundRect(cx - r, cy - 5, r * 2, 10, 5); sx.fill(); }
    else { sx.beginPath(); sx.ellipse(cx, cy, r, r * open, 0, 0, Math.PI * 2); sx.fill(); }
  }
}
function quote(scale = 1, ox = 0, alpha = 1, rot = 0, g = face.glyph) {
  if (scale <= .01 || alpha <= .01) return;
  sx.save(); sx.globalAlpha = alpha; sx.translate(ox + face.look.x * 14, -face.look.y * 10); sx.rotate(rot); sx.scale(scale, scale);
  if (g === "dollar" || g === "qmark") {                         // pricing: $, faq: ?
    sx.font = "500 250px \"Geist\", Arial, sans-serif"; sx.textAlign = "center"; sx.textBaseline = "middle"; sx.fillText(g === "dollar" ? "$" : "?", 0, 12); sx.restore(); return;
  }
  if (g === "check") {                                  // protocol section: a bold tick (signed / verified)
    sx.lineWidth = 40; sx.lineCap = "round"; sx.lineJoin = "round"; sx.strokeStyle = "#fff";
    sx.beginPath(); sx.moveTo(-96, 2); sx.lineTo(-30, 66); sx.lineTo(100, -76); sx.stroke(); sx.restore(); return;
  }
  sx.scale(-1, 1); sx.translate(10, -40);                           // opening quote: the "99" glyph mirrored
  for (const o of [-78, 52]) {
    sx.beginPath(); sx.roundRect(o, -18, 70, 104, 8); sx.fill();
    sx.beginPath(); sx.moveTo(o + 70, -18); sx.lineTo(o + 70, -38); sx.quadraticCurveTo(o + 52, -118, o + 4, -122); sx.lineTo(o + 4, -92); sx.quadraticCurveTo(o + 30, -84, o + 30, -18); sx.closePath(); sx.fill();
  }
  sx.restore();
}
function drawFace(dt) {
  const W = SC.width, H = SC.height;
  sx.fillStyle = "#07080a"; sx.fillRect(0, 0, W, H);
  const g = sx.createRadialGradient(W * .5, H * .45, 10, W * .5, H * .5, W * .7); g.addColorStop(0, "rgba(40,44,52,.55)"); g.addColorStop(1, "rgba(0,0,0,0)");
  sx.fillStyle = g; sx.fillRect(0, 0, W, H);
  sx.strokeStyle = "rgba(150,160,180,.16)"; sx.lineWidth = 2;        // faint pixel grid, like a small LCD
  for (let x = 40; x < W; x += 64) { sx.beginPath(); sx.moveTo(x, 0); sx.lineTo(x, H); sx.stroke(); }
  for (let y = 34; y < H; y += 64) { sx.beginPath(); sx.moveTo(0, y); sx.lineTo(W, y); sx.stroke(); }

  const A = face.anim; let scan = -1, flash = 0, crt = 1;
  if (A) { A.t += dt; if (A.t >= A.dur) { if (A.kind === "toQuote" || A.kind === "swap") face.mode = "quote"; if (A.kind === "toEyes" || A.kind === "power") face.mode = "eyes"; face.anim = null; } }
  const x = face.anim ? A.t / A.dur : 1;

  sx.save(); sx.translate(W / 2, H / 2);
  sx.fillStyle = "#fff"; sx.shadowColor = "rgba(255,255,255,.7)"; sx.shadowBlur = 18;
  const open = 1 - face.blink;
  if (!face.anim) {
    if (face.mode === "eyes") eyes(1, open);
    else quote(1);
  } else if (A.kind === "power") {                 // CRT: a line opens into the picture, then the eyes pop
    crt = sm(0, .35, x); scan = 1 - sm(.1, .5, x);
    if (x > .35) eyes(easeOutBack(sm(.35, .8, x)), 1);
  } else if (A.kind === "toQuote") {                // eyes squeeze shut, a flash wipe, quote bounces in
    if (x < .35) eyes(1, 1 - sm(0, .3, x));
    flash = Math.max(0, 1 - Math.abs(x - .4) * 6); scan = sm(.3, .62, x);
    if (x > .42) quote(easeOutBack(sm(.42, .95, x)), 0, sm(.42, .55, x), (1 - sm(.42, .95, x)) * -.35);
  } else if (A.kind === "toEyes") {                 // quote shrinks to a point, eyes spring open
    if (x < .45) quote(1 - sm(0, .42, x), 0, 1 - sm(.25, .42, x), sm(0, .42, x) * .5, face.glyphPrev);
    flash = Math.max(0, 1 - Math.abs(x - .45) * 7);
    if (x > .45) eyes(1, Math.min(1.25, easeOutBack(sm(.45, .9, x))));
  } else if (A.kind === "swap") {                   // old quote slides out, scanline, new one slides in from the other side
    const d = A.dir;
    if (x < .45) quote(1, -d * 420 * sm(0, .45, x) ** 2, 1 - sm(.2, .45, x), 0, face.glyphPrev);
    scan = sm(.25, .7, x);
    if (x > .4) quote(1, d * 420 * (1 - easeOutBack(sm(.4, 1, x))), sm(.4, .6, x));
  } else if (A.kind === "happy") {                  // ^ ^ then back to round eyes
    const h = x > .12 && x < .78 ? 1 : 0;
    if (face.mode === "eyes") eyes(1 + (h ? .05 * Math.sin(x * 30) : 0), h ? 1 : open, h);
    else quote(1 + .08 * Math.sin(x * Math.PI));
  }
  sx.restore();

  if (crt < 1) {                                     // power-on: dark except a thin bright line that opens up
    const hh = Math.max(4, H * crt);
    sx.fillStyle = "#07080a"; sx.fillRect(0, 0, W, (H - hh) / 2); sx.fillRect(0, (H + hh) / 2, W, (H - hh) / 2);
    sx.fillStyle = `rgba(255,255,255,${.6 * (1 - crt)})`; sx.fillRect(0, H / 2 - 2, W, 4);
  }
  if (scan >= 0 && scan <= 1) {                      // a soft scan bar sweeping down
    const y = scan * (H + 80) - 40, gr = sx.createLinearGradient(0, y - 40, 0, y + 40);
    gr.addColorStop(0, "rgba(255,255,255,0)"); gr.addColorStop(.5, "rgba(190,210,255,.16)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    sx.fillStyle = gr; sx.fillRect(0, y - 40, W, 80);
  }
  if (flash > 0) { sx.fillStyle = `rgba(255,255,255,${.22 * flash})`; sx.fillRect(0, 0, W, H); }
  screenTex.needsUpdate = true;
}

/* ---------- bezel: conic rainbow, emissive ---------- */
function bezelTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 512; const x = c.getContext("2d");
  const g = x.createConicGradient(-Math.PI * .02, 256, 256);
  [[0, "#c9463a"], [.1, "#d4682f"], [.2, "#cbb02a"], [.3, "#bfc22c"], [.4, "#93c95a"], [.5, "#38c0b8"], [.6, "#2fb3d0"], [.7, "#4a58d6"], [.8, "#5b45c4"], [.9, "#7a3fb0"], [1, "#c9463a"]].forEach(([o, col]) => g.addColorStop(o, col));
  x.fillStyle = g; x.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; return t;
}

/* ---------- load the robot ---------- */
const parts = {};
const rig = new THREE.Group(); scene.add(rig);
const draco = new DRACOLoader().setDecoderPath("https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/libs/draco/gltf/");
new GLTFLoader().setDRACOLoader(draco).load("/models/robot.glb?v=2", (gltf) => {
  const root = gltf.scene;
  root.traverse((o) => {
    if (o.name) parts[o.name] = o;
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    if (o.geometry.attributes.color) o.material.vertexColors = true;   // Cycles-baked ambient occlusion
    const n = o.material?.name || "";
    if (n === "Plastic") { o.material.color.set("#a49b95"); Object.assign(o.material, { roughness: .7 }); }
    if (n === "Dark" || n === "Joint") { o.material.color.set(n === "Dark" ? "#4b4745" : "#3d3a38"); o.material.roughness = .6; }
    if (n === "Pedestal") o.material.color.set("#141417");
    if (n === "Bezel") o.material = new THREE.MeshStandardMaterial({ map: bezelTexture(), roughness: .4, metalness: 0, envMapIntensity: .45 });
    if (n === "Screen") o.material = new THREE.MeshStandardMaterial({ color: "#000", emissiveMap: screenTex, emissive: "#fff", emissiveIntensity: 1, roughness: .5, metalness: 0, envMapIntensity: .15 });
    if (n === "Led") {
      const col = { Led0: "#ff7ad9", Led1: "#43e7ff", Led2: "#ff9d5c", AntennaTip: "#cfc8ff" }[o.name] || "#fff";
      o.material = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: o.name === "AntennaTip" ? .35 : 2.2 });
    }
  });
  // the bezel's map doubles as its glow: emissive from the same gradient
  const bz = parts.Bezel; if (bz) { bz.material.emissiveMap = bz.material.map; bz.material.emissive = new THREE.Color("#fff"); bz.material.emissiveIntensity = .55; }
  if (parts.Screen) parts.Screen.position.z += 0.02;           // lift the glass off the shell face (no z-fighting)
  // the Blender box pedestal is replaced by a slim round stage: glossy top, rainbow rim, soft glow on the floor
  if (parts.Pedestal) parts.Pedestal.visible = false;
  const stage = new THREE.Group(); stage.name = "Stage";
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.08, .16, 96), new THREE.MeshPhysicalMaterial({ color: "#16151c", roughness: .28, metalness: .2, clearcoat: 1, clearcoatRoughness: .2 }));
  disc.position.y = .29; disc.receiveShadow = true; stage.add(disc);
  const rimTex = bezelTexture(); rimTex.wrapS = THREE.RepeatWrapping;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.035, .022, 16, 160), new THREE.MeshBasicMaterial({ map: rimTex, toneMapped: false }));
  rim.rotation.x = Math.PI / 2; rim.position.y = .37; stage.add(rim);
  const gc = document.createElement("canvas"); gc.width = gc.height = 256; const gx = gc.getContext("2d");
  const gg = gx.createRadialGradient(128, 128, 20, 128, 128, 128); gg.addColorStop(0, "rgba(122,92,255,.55)"); gg.addColorStop(.45, "rgba(60,180,255,.18)"); gg.addColorStop(1, "rgba(0,0,0,0)");
  gx.fillStyle = gg; gx.fillRect(0, 0, 256, 256);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(gc), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.rotation.x = -Math.PI / 2; glow.position.y = .2; stage.add(glow);
  root.add(stage); parts.Stage = stage; parts.Rim = rim;
  rig.add(root);
  document.body.classList.add("ready");
});

/* ---------- section poses ---------- */
// cam: camera position, tgt: look-at, yaw: robot turn, head: [yaw, pitch, roll] base pose, x: robot shift
const POSE = {
  intro:    { cam: [2.4, 3.7, 13.6], tgt: [0.3, 1.9, 0], yaw: -0.62, head: [-0.34, 0.3, 0.2], x: 0.15 },
  product:  { cam: [0.0, 2.9, 8.1], tgt: [0.0, 3.02, 0], yaw: 0.0, head: [0, 0, 0], x: 0 },
  how:      { cam: [0.0, 2.3, 12.6], tgt: [0.0, 1.95, 0], yaw: -0.45, head: [-0.2, 0.06, 0.1], x: 2.35 },
  protocol: { cam: [0.0, 2.62, 7.9], tgt: [0.0, 2.66, 0], yaw: 0.06, head: [0.06, 0.02, 0], x: 0 },
  pricing:  { cam: [0.0, 2.3, 12.6], tgt: [0.0, 1.95, 0], yaw: 0.45, head: [0.2, 0.06, -0.1], x: -2.35 },
  faq:      { cam: [0.0, 2.55, 10.4], tgt: [0.0, 2.35, 0], yaw: -0.4, head: [-0.16, 0.12, 0.08], x: 2.1 },
  start:    { cam: [0.0, 2.3, 12.2], tgt: [0.0, 1.95, 0], yaw: -0.42, head: [-0.18, 0.08, 0.1], x: 2.15 },
};
const GLYPH = { protocol: "check", pricing: "dollar", faq: "qmark" };
const POSES = [...document.querySelectorAll(".sec")].map((el) => POSE[el.dataset.id]);
const poseAt = (p) => {
  const i = clamp(Math.floor(p), 0, POSES.length - 2), t = ease(clamp(p - i, 0, 1)), a = POSES[i], b = POSES[i + 1];
  const mix = (k) => a[k].map((v, j) => lerp(v, b[k][j], t));
  return { cam: mix("cam"), tgt: mix("tgt"), yaw: lerp(a.yaw, b.yaw, t), head: mix("head"), x: lerp(a.x, b.x, t) };
};

/* =================================================================== section control */
const secs = $$(".sec");
const N = secs.length;
let cur = clamp(Q.has("s") ? (isNaN(+Q.get("s")) ? secs.findIndex((el) => el.dataset.id === Q.get("s")) : +Q.get("s")) : 0, 0, N - 1), lock = 0, prog = cur, progV = 0;
const idOf = (n) => secs[n].dataset.id;
const indexOf = (id) => secs.findIndex((el) => el.dataset.id === id);
function go(n) {
  n = clamp(n, 0, N - 1); if (n === cur || performance.now() < lock) return;
  const prev = cur; cur = n; lock = performance.now() + 1400;
  secs[prev].classList.remove("on"); secs[prev].classList.add("leave");
  setTimeout(() => secs[prev].classList.remove("leave"), 700);
  setTimeout(() => enter(n), 620);
  document.body.dataset.s = idOf(n);
  paintRail(n);
  // face: glyph sections show an icon, the rest show eyes
  const gp = GLYPH[idOf(prev)], gn = GLYPH[idOf(n)];
  face.glyphPrev = gp || face.glyph;
  if (gn) face.glyph = gn;
  if (gn && !gp) play("toQuote"); else if (gn && gp) play("swap", n > prev ? 1 : -1); else if (gp) play("toEyes"); else play("happy");
}
function enter(n) {
  secs[n].classList.add("on");
  scrambleAll();
}
function paintRail(n) {
  const l = $("#raillabel"); l.style.opacity = 0;
  setTimeout(() => { l.textContent = secs[n].dataset.label; l.style.opacity = 1; }, 300);
  $$("#dots i").forEach((d, i) => d.classList.toggle("on", i === n));
}
$("#dots").innerHTML = secs.map(() => "<i></i>").join("");
addEventListener("wheel", (e) => { if (Math.abs(e.deltaY) > 8) go(cur + Math.sign(e.deltaY)); }, { passive: true });
let ty = null;
addEventListener("touchstart", (e) => { ty = e.touches[0].clientY; }, { passive: true });
addEventListener("touchend", (e) => { if (ty === null) return; const d = ty - e.changedTouches[0].clientY; if (Math.abs(d) > 40) go(cur + Math.sign(d)); ty = null; });
addEventListener("keydown", (e) => {
  if (["ArrowDown", "PageDown", " "].includes(e.key)) go(cur + 1);
  if (["ArrowUp", "PageUp"].includes(e.key)) go(cur - 1);
  if (idOf(cur) === "protocol" && e.key === "ArrowRight") review(1);
  if (idOf(cur) === "protocol" && e.key === "ArrowLeft") review(-1);
});
$("#scrollbtn").addEventListener("click", (e) => { e.preventDefault(); go(1); });
$$("[data-go]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); lock = 0; go(indexOf(a.dataset.go)); }));
$("#annx").addEventListener("click", () => document.body.classList.add("noann"));

// every direct child of a section rises in when the section opens (staggered)
secs.forEach((sec) => [...sec.children].forEach((el, k) => { el.classList.add("rv"); el.style.transitionDelay = `${k * 70}ms`; }));

/* ---------- hero: prompt typing ---------- */
const PROMPTS = ["excelsior run --budget 2.00 -- python scraper.py", "excelsior run --worker node --cloud -- node build.js", "excelsior quote 600", "excelsior verify 0x7f3a…c21e", "excelsior account --cloud"];
(async function typeLoop() {
  // the box is never empty: the old command fades, the new one types in, the next one waits underneath
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), el = $("#ptext");
  let i = 0;
  for (;;) {
    // non-breaking hyphens, so a flag like --budget never splits across two lines
    const nb = (x) => x.replace(/-/g, "‑");
    const t = nb(PROMPTS[i % PROMPTS.length]); $("#pnext").textContent = nb(PROMPTS[(i + 1) % PROMPTS.length]);
    el.style.opacity = 1;
    for (let k = 1; k <= t.length; k++) { el.textContent = t.slice(0, k); await sleep(reduce ? 0 : 24 + Math.random() * 26); }
    await sleep(2800);
    el.style.opacity = 0; await sleep(280);
    i++;
  }
})();

// X link: set from /api/cloud (EXCELSIOR_X on the server); the icon stays visible meanwhile
fetch("/api/cloud").then((r) => (r.ok ? r.json() : null)).then((c) => { if (c?.x) $$("#xlink, #footx").forEach((a) => { a.href = c.x; a.hidden = false; }); }).catch(() => {});

/* ---------- how it works: sliding tabs ---------- */
const TABS = [
  ["Python sandbox", "PYTHON 3.12", "python:3.12-slim in its own container. Bring a script, get the output and a signed receipt."],
  ["Node sandbox", "NODE 22", "node:22-slim for build steps, scrapers and agent tools written in JavaScript."],
  ["Shell sandbox", "ALPINE 3.20", "A plain shell for quick commands, with the same limits and the same per-second billing."],
  ["Local mode", "YOUR MACHINE", "Without --cloud the command runs on your own machine. Seconds are metered and signed, and no money moves."],
  ["Budget cap", "SAFETY", "When a session's budget runs out the sandbox is destroyed and the command exits with code 124."],
  ["Idle timeout", "SAFETY", "A sandbox nobody uses closes after 5 minutes, and the rest of its budget goes back to your balance."],
  ["CLI", "excelsior", "run, quote, receipts, verify, account and whoami. Every run exits with the command's own exit code."],
  ["SDK", "npm install excelsior", "open, exec and stop: a metered session in four lines from any Node 18 script or agent."],
];
const track = $("#track");
const tabEls = TABS.map(([t], i) => { const d = document.createElement("div"); d.innerHTML = `<span class="n">${String(i + 1).padStart(2, "0")}</span><span class="t">${t.toUpperCase()}</span>`; track.appendChild(d); return d; });
let tab = 0;
function placeTabs() {
  const w = tabEls[0].offsetWidth || innerWidth * .33;
  tabEls.forEach((d, i) => { d.style.transform = `translateX(${(i - tab) * w}px)`; d.classList.toggle("act", i === tab); });
  const tt = $(".tabtext"); tt.classList.add("swapping");
  setTimeout(() => { $("#tabk").textContent = TABS[tab][1]; $("#tabt").textContent = TABS[tab][2]; tt.classList.remove("swapping"); }, 260);
}
placeTabs(); addEventListener("resize", placeTabs);
setInterval(() => { if (idOf(cur) !== "product") return; tab = (tab + 1) % TABS.length; placeTabs(); nod(.06); if (!face.anim) play("happy"); }, 3200);

// the CLI card types a session, meters it and settles, then loops
(async function cliLoop() {
  const el = $("#cli"), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const meter = (n) => { const f = Math.round(n / 412 * 12); return `<span class="warm">⧗</span> ${n >= 412 ? "metered " : "metering"}  ${String(n).padStart(3, " ")}s  <span class="ok">${"█".repeat(f)}</span><span class="dim">${"░".repeat(12 - f)}</span>  ${(n * .0004).toFixed(4)} USDG`; };
  const cmd = "excelsior run --budget 2.00 -- python scraper.py";
  for (;;) {
    if (idOf(cur) !== "product") { await wait(400); continue; }
    let out = [];
    for (let i = 0; i <= cmd.length; i++) { el.innerHTML = `<span class="p">$</span> <span class="wt">${cmd.slice(0, i)}</span><span class="cur"></span>`; await wait(reduce ? 0 : 24 + Math.random() * 30); }
    out.push(`<span class="p">$</span> <span class="wt">${cmd}</span>`); await wait(380);
    for (const l of [`<span class="ok">✓</span> session opened   <span class="dim">0x7f3a…c21e</span>`, `  rate 0.0004 USDG/s · budget 2.00 USDG · worker python`]) { out.push(l); el.innerHTML = out.join("\n"); await wait(380); }
    for (let n = 0; n <= 412; n += 6) { el.innerHTML = [...out, meter(Math.min(n, 412))].join("\n"); await wait(18); }
    out.push(meter(412));
    for (const l of [`<span class="ok">✓</span> receipt signed   <span class="dim">~/.excelsior/receipts/0x7f3a….json</span>`, `<span class="ok">✓</span> settled <span class="warm">0.1648 USDG</span> · refund 1.8352 USDG`]) { out.push(l); el.innerHTML = out.join("\n"); await wait(420); }
    el.innerHTML = out.join("\n") + `\n<span class="p">$</span> <span class="cur"></span>`; await wait(3800);
  }
})();

/* ---------- product: scramble title ---------- */
const GLYPHS = "ABCDEFGHJKLMNOPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz0123456789#%&/<>";
function scramble(el) {
  const final = el.dataset.scramble; let f = 0; const total = 26;
  clearInterval(el._t);
  el._t = setInterval(() => {
    f++;
    el.textContent = [...final].map((ch, i) => (ch === " " ? " " : f > (i / final.length) * total * .7 + total * .3 ? ch : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join("");
    if (f >= total) { clearInterval(el._t); el.textContent = final; }
  }, 38);
}
function scrambleAll() { $$(`.sec.on [data-scramble]`).forEach((el, i) => setTimeout(() => scramble(el), i * 160)); }

/* ---------- protocol: what Excelsior provides ---------- */
const FEATS = [
  { name: "Signed receipts", role: "ED25519 · EVERY SESSION", q: "Every session ends in a receipt: seconds, cost and a hash of the output, signed by the node that ran it.", small: "Any edit to any field breaks the signature.", tryt: "Check one yourself: excelsior verify <receipt>" },
  { name: "Deposit vault", role: "USDG · ROBINHOOD CHAIN", q: "Deposit once into the vault. Each session holds its budget and gives back what it did not use.", small: "The node credits a deposit once, after 3 confirmations, keyed by transaction and log.", tryt: "Fund an account at /fund" },
  { name: "Locked-down sandboxes", role: "SHELL · PYTHON · NODE", q: "Strangers' code runs in its own container: no network, read-only root, 512 MB, 1 CPU.", small: "When the budget runs out the sandbox is destroyed. Idle ones close after 5 minutes.", tryt: "Pick a worker with --worker" },
  { name: "One-file SDK", role: "CLI · SDK · NO DEPENDENCIES", q: "Open a session, exec commands, stop it for a receipt. Four calls from any agent.", small: "Works from Claude, Cursor or any script that can run Node 18.", tryt: "npm install excelsior" },
  { name: "No account", role: "YOUR KEY IS THE LOGIN", q: "No API key, no sign-up. The key on your machine signs every request.", small: "Requests older than 60 seconds or with a reused nonce are refused.", tryt: "See your id: excelsior whoami" },
];
let rv = 0;
function paintReview(swap) {
  const r = FEATS[rv], n = FEATS[rv + 1] || null;
  const set = () => {
    $("#rnum").textContent = String(rv + 1).padStart(2, "0"); $("#rname").textContent = r.name; $("#rav").textContent = String(rv + 1).padStart(2, "0"); $("#rrole").textContent = r.role; $("#rquote").textContent = r.q;
    $("#rtry").textContent = r.tryt;
    $(".rnext").style.visibility = n ? "visible" : "hidden"; if (n) { $("#rnum2").textContent = String(rv + 2).padStart(2, "0"); $("#rquote2").textContent = n.q; $("#rsmall2").textContent = n.small; }
  };
  if (!swap) return set();
  const els = [$("#rquote"), $(".who"), $("#rrole"), $(".rnext"), $(".try")];
  els.forEach((e) => { e.classList.add("swap", "out"); });
  setTimeout(() => { set(); els.forEach((e) => { e.classList.remove("out"); e.classList.add("pre"); }); requestAnimationFrame(() => requestAnimationFrame(() => els.forEach((e) => e.classList.remove("pre")))); }, 380);
}
function review(d) {
  const n = rv + d; if (n < 0 || n >= FEATS.length) { nod(-d * .08); return; }   // no wrap: stop at the first and the last
  rv = n; paintReview(true); nod(d * .18); play("swap", d); paintArrows();
}
function paintArrows() { $("#prev").classList.toggle("off", rv === 0); $("#next").classList.toggle("off", rv === FEATS.length - 1); }
$("#next").addEventListener("click", () => review(1));
$("#prev").addEventListener("click", () => review(-1));
paintReview(false); paintArrows();

/* ---------- get started: copy line + a real receipt from the engine ---------- */
const RECEIPT = { v: 1, mode: "local", session: "0xb285c65f…6449311af", worker: "node", seconds: 1, rate: "0.000400 USDG/s", budget: "0.050000 USDG", paid: "0.000400 USDG", refund: "0.049600 USDG", status: "completed", settlement: "simulated", output: "sha256:084c799c…a19839cc0", node: { id: "0x08e72851…464a373b" }, sig: "YNRVT32N…6QmHDw==" };
$("#rcpt").innerHTML = JSON.stringify(RECEIPT, null, 2).replace(/"([a-z]+)":/g, '<span class="k">"$1"</span>:').replace(/: "([^"]*)"/g, ': <span class="s">"$1"</span>').replace(/: (\d+)/g, ': <span class="n">$1</span>');
$("#copy").addEventListener("click", () => navigator.clipboard?.writeText($("#inst").textContent).then(() => { $("#copy").textContent = "Copied"; setTimeout(() => ($("#copy").textContent = "Copy"), 1500); }).catch(() => {}));

/* ---------- token: the CA shows once it is saved in /studio ---------- */
fetch("/api/token").then((r) => (r.ok ? r.json() : null)).then((t) => {
  if (!t || !t.live || !t.ca) return;
  $("#caAddr").textContent = t.ca.slice(0, 6) + "…" + t.ca.slice(-4); $("#caAddr").title = t.ca; $("#caBuy").href = t.buy; $("#caBuy").hidden = false; $("#caCopy").hidden = false; $("#ca").classList.remove("soon");
  $("#caCopy").onclick = () => navigator.clipboard?.writeText(t.ca).then(() => { $("#caCopy").textContent = "Copied"; setTimeout(() => ($("#caCopy").textContent = "Copy"), 1500); });
}).catch(() => {});

/* =================================================================== robot motion */
// The cursor drives a look target. The body turns and leans toward it and the head turns further on top (a spring, so it
// overshoots a little). If the cursor rests for a few seconds the robot looks around on its own until it moves again.
const mouse = new THREE.Vector2(), look = new THREE.Vector2(), lookV = new THREE.Vector2();
let lastMove = -10;
addEventListener("pointermove", (e) => { mouse.set((e.clientX / innerWidth) * 2 - 1, -((e.clientY / innerHeight) * 2 - 1)); lastMove = performance.now() / 1000; });
let nodV = 0, nodX = 0;
function nod(a) { nodV += a * 6; }
let nextBlink = 1.5, blinkT = -1;

function size() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w / h < .9 ? 38 : 26;                       // phones: wider lens so the robot still fits
  camera.updateProjectionMatrix();
}
size(); addEventListener("resize", size);

const clock = new THREE.Clock();
const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3();
function frame() {
  const dt = Math.min(clock.getDelta(), .05), t = clock.elapsedTime;
  // spring the section progress toward the current section
  const k = 11, c = 2 * Math.sqrt(k) * 1.0;
  progV += ((cur - prog) * k - progV * c) * dt; prog += progV * dt;
  const P = poseAt(prog);

  // look target: the cursor, or a slow wander once it has been still for 3.5 s
  const idle = !Q.has("still") && performance.now() / 1000 - lastMove > 3.5;   // ?still: no wander (screenshots)
  const tx = idle ? Math.sin(t * .45) * .55 + Math.sin(t * 1.3) * .12 : mouse.x;
  const tyy = idle ? Math.sin(t * .31 + 1) * .3 : mouse.y;
  const kk = 34, cc = 2 * Math.sqrt(kk) * .72;                       // under-damped: a small overshoot feels alive
  lookV.x += ((tx - look.x) * kk - lookV.x * cc) * dt; lookV.y += ((tyy - look.y) * kk - lookV.y * cc) * dt;
  look.x += lookV.x * dt; look.y += lookV.y * dt;

  camPos.set(...P.cam); camTgt.set(...P.tgt);
  camPos.x += look.x * .1; camPos.y += look.y * .05;                // a touch of parallax
  camera.position.copy(camPos); camera.lookAt(camTgt);

  const hero = clamp(1 - prog, 0, 1);
  // body: turn + lean toward the target
  rig.position.x = P.x;
  rig.rotation.y = P.yaw + look.x * (.36 - hero * .08) + Math.sin(t * .4) * .015;
  rig.rotation.x = -look.y * .045;
  rig.rotation.z = -look.x * .035 - lookV.x * .006;
  const H = parts.Head;
  if (H) {
    nodV += (-nodX * 60 - nodV * 9) * dt; nodX += nodV * dt;
    const base = P.head.map((v) => v * (.55 + .45 * hero * (idle ? 1 : .6)));   // the hero tilt softens while it watches you
    H.rotation.y = base[0] + look.x * .4 + nodX * .6;
    H.rotation.x = base[1] - look.y * .34 + Math.abs(nodX) * .2;
    H.rotation.z = base[2] - look.x * .1 - lookV.x * .012;
    face.look.set(clamp(look.x * .9, -1, 1), clamp(look.y * .9, -1, 1));
  }
  // arms swing a little against the turn
  if (parts.ArmL) { parts.ArmL.rotation.x = Math.sin(t * .9) * .05 + lookV.x * .02; parts.ArmL.rotation.z = -look.x * .06; }
  const wave = clamp(prog - (N - 2), 0, 1);                                // last section: the right arm comes up and waves
  if (parts.ArmR) { parts.ArmR.rotation.x = Math.sin(t * .9 + 1.4) * .05 - lookV.x * .02; parts.ArmR.rotation.z = -look.x * .06 + wave * (2.5 + Math.sin(t * 7) * .28); }
  if (parts.Robot) parts.Robot.position.y = Math.sin(t * 1.3) * .012;

  // face: blink underneath whatever transition is playing
  if (blinkT < 0 && t > nextBlink) blinkT = 0;
  if (blinkT >= 0) { blinkT += dt; face.blink = Math.sin(clamp(blinkT / .22, 0, 1) * Math.PI); if (blinkT > .22) { blinkT = -1; face.blink = 0; nextBlink = t + 2 + Math.random() * 3.5; } }
  drawFace(dt);
  if (parts.Rim) parts.Rim.rotation.z = t * .25;

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

/* ---------- title frames: chamfered gradient outlines like the reference (SVG, sized to each word) ---------- */
function frameTitles() {
  document.querySelectorAll(".w").forEach((el, i) => {
    el.querySelector("svg.fr")?.remove();
    const w = el.offsetWidth, h = el.offsetHeight, c = Math.min(14, h * .18), s = 2.2;
    const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "fr"); svg.setAttribute("width", w + 4); svg.setAttribute("height", h + 4); svg.setAttribute("viewBox", `-2 -2 ${w + 4} ${h + 4}`);
    const id = "fg" + i;
    const top = el.classList.contains("w1");
    // first word: top edge cyan > blue > violet with a chamfered top-left; bottom edge yellow > orange > red rising at the right
    // second word: left edge green > yellow, chamfered bottom-left, bottom yellow > orange, right edge red up to a chamfered top-right
    const grads = top
      ? [[`${id}a`, 0, 0, 1, 0, [["#3ee0c8", 0], ["#3ccfff", .25], ["#4a58d6", .6], ["#6a3fd0", 1]]], [`${id}b`, 0, 0, 1, 0, [["#cbb02a", 0], ["#d4682f", .6], ["#c9463a", 1]]]]
      : [[`${id}a`, 0, 0, 1, 1, [["#3ee0c8", 0], ["#93c95a", .35], ["#cbb02a", .6], ["#d4682f", .8], ["#c9463a", 1]]]];
    const defs = document.createElementNS(ns, "defs");
    for (const [gid, x1, y1, x2, y2, stops] of grads) {
      const g = document.createElementNS(ns, "linearGradient"); g.id = gid; g.setAttribute("x1", x1); g.setAttribute("y1", y1); g.setAttribute("x2", x2); g.setAttribute("y2", y2);
      for (const [col, o] of stops) { const st = document.createElementNS(ns, "stop"); st.setAttribute("offset", o); st.setAttribute("stop-color", col); g.appendChild(st); }
      defs.appendChild(g);
    }
    svg.appendChild(defs);
    const path = (d, gid) => { const p = document.createElementNS(ns, "path"); p.setAttribute("d", d); p.setAttribute("fill", "none"); p.setAttribute("stroke", `url(#${gid})`); p.setAttribute("stroke-width", s); p.setAttribute("stroke-linejoin", "round"); svg.appendChild(p); };
    if (top) {
      path(`M0 ${h * .62} L0 ${c} L${c} 0 L${w * 1.0} 0`, `${id}a`);
      path(`M${w * .38} ${h} L${w - c} ${h} L${w} ${h - c}`, `${id}b`);
    } else {
      path(`M0 0 L0 ${h - c} L${c} ${h} L${w} ${h} L${w} ${c} L${w - c} 0`, `${id}a`);
    }
    el.appendChild(svg);
  });
}
document.fonts.ready.then(frameTitles); addEventListener("resize", frameTitles);

/* ---------- start ---------- */
document.body.dataset.s = idOf(cur); paintRail(cur);
$("#raillabel").textContent = secs[cur].dataset.label;
setTimeout(() => enter(cur), 150);
if (GLYPH[idOf(cur)]) { face.glyph = GLYPH[idOf(cur)]; face.mode = "quote"; } else play("power");
// content renders: ?bare hides every panel (transparent page, robot only); ?face=eyes|check|dollar|qmark sets the face
if (Q.has("bare")) { document.body.classList.add("bare"); document.documentElement.classList.add("bare"); }
if (Q.get("face")) { const f = Q.get("face"); face.anim = null; if (f === "eyes") face.mode = "eyes"; else { face.glyph = f; face.mode = "quote"; } }
window.__robot = { face, play, nod: (a) => nod(a) };
requestAnimationFrame(frame);
