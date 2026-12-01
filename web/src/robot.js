// Excelsior robot for the Chronark-layout page (forked from main.js): one fixed stage, three sections switched by scroll (wheel / touch / keys / the scroll button).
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

const key = new THREE.DirectionalLight("#fff6ef", 1.25); key.position.set(-4, 7, 6); scene.add(key); scene.add(key.target);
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
    sx.font = "600 250px \"General Sans\", Arial, sans-serif"; sx.textAlign = "center"; sx.textBaseline = "middle"; sx.fillText(g === "dollar" ? "$" : "?", 0, 12); sx.restore(); return;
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
  rig.add(root);
  document.body.classList.add("ready");
});

/* =================================================================== the robot rides along the page */
// Hero: big, standing to the right of the headline. Scrolling past the hero shrinks it into the bottom-right corner,
// where it stays to the footer: it watches the cursor, changes its face per section and waves at "Get started".
const mouse = new THREE.Vector2(), look = new THREE.Vector2(), lookV = new THREE.Vector2();
let lastMove = -10;
addEventListener("pointermove", (e) => { mouse.set((e.clientX / innerWidth) * 2 - 1, -((e.clientY / innerHeight) * 2 - 1)); lastMove = performance.now() / 1000; });
let nodV = 0, nodX = 0, nextBlink = 1.5, blinkT = -1, waveS = 0, dockS = 0;
const nod = (a) => { nodV += a * 6; };

// where the robot stands, as screen fractions: fx = centre x, fy = centre y, fh = robot height / viewport height
function placement(dock) {
  if (innerWidth < 900) return { fx: .86, fy: .87, fh: .2 };          // one-column layout: the robot rides in the corner
  const hero = { fx: .5, fy: .6, fh: .64 }, mid = { fx: .5, fy: .56, fh: .6 };   // always the middle column
  return { fx: lerp(hero.fx, mid.fx, dock), fy: lerp(hero.fy, mid.fy, dock), fh: lerp(hero.fh, mid.fh, dock) };
}
const ROBOT_H = 3.35, ROBOT_MID = 1.75;    // world units: feet at ~0.38 (pedestal top), antenna tip ~3.7

// face per section
const SEC_GLYPH = { provide: "check", pricing: "dollar", docs: "qmark" };
let secNow = "hero";
function setFace(next) {
  if (next === secNow) return;
  const gp = SEC_GLYPH[secNow], gn = SEC_GLYPH[next];
  face.glyphPrev = gp || face.glyph; if (gn) face.glyph = gn;
  if (gn && !gp) play("toQuote"); else if (gn && gp) play("swap", 1); else if (gp) play("toEyes"); else play("happy");
  secNow = next; nod(.12);
}
function trackSection() {
  const mid = scrollY + innerHeight * .5;
  let id = "hero";
  for (const el of document.querySelectorAll("main > section[id]")) if (el.offsetTop <= mid) id = el.id;
  if (scrollY + innerHeight >= document.documentElement.scrollHeight - 4) id = "start";
  setFace(id);
}
addEventListener("scroll", trackSection, { passive: true });

// the live meter in the "Run by the Second" card
(function meterLoop() {
  let n = 0; const s = $("#mSec"), p = $("#mPaid"), b = $("#mBar"); if (!s) return;
  setInterval(() => { n = n >= 412 ? 0 : n + 4; s.textContent = n + "s"; p.textContent = (n * .0004).toFixed(4) + " USDG"; b.style.width = (n / 412 * 100) + "%"; }, 60);
})();

function size() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.fov = 26; camera.updateProjectionMatrix();
}
size(); addEventListener("resize", size);

const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), .05), t = clock.elapsedTime;
  const heroH = ($(".hero")?.offsetHeight || innerHeight);
  const dockT = clamp(scrollY / (heroH * .6), 0, 1);
  dockS += (dockT - dockS) * (1 - Math.exp(-dt * 6));
  const D = ease(dockS);

  // camera distance so the robot takes fh of the viewport height; shift the target so it lands at (fx, fy)
  const P = placement(D);
  const visH = ROBOT_H / P.fh, dist = visH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  const visW = visH * camera.aspect;
  const offX = (P.fx - .5) * visW, offY = (P.fy - .5) * visH;
  camera.position.set(0, ROBOT_MID + offY + .25, dist); camera.lookAt(0, ROBOT_MID + offY, 0);
  rig.position.x = offX;
  key.position.set(offX - 4, 7, 6); key.target.position.set(offX, 1.5, 0); key.target.updateMatrixWorld();   // shadows follow the robot

  // look target: the cursor, or a slow wander once it rests
  const idle = !Q.has("still") && performance.now() / 1000 - lastMove > 3.5;
  const tx = idle ? Math.sin(t * .45) * .55 + Math.sin(t * 1.3) * .12 : mouse.x, ty = idle ? Math.sin(t * .31 + 1) * .3 : mouse.y;
  const kk = 34, cc = 2 * Math.sqrt(kk) * .72;
  lookV.x += ((tx - look.x) * kk - lookV.x * cc) * dt; lookV.y += ((ty - look.y) * kk - lookV.y * cc) * dt;
  look.x += lookV.x * dt; look.y += lookV.y * dt;
  // the cursor relative to the robot's own spot on screen, so it really looks at the pointer
  const lx = clamp(look.x - (P.fx * 2 - 1), -1.2, 1.2), ly = clamp(look.y + (P.fy * 2 - 1), -1.2, 1.2);

  rig.rotation.y = lerp(-0.55, 0, D) + lx * .36 + Math.sin(t * .4) * .015;
  rig.rotation.x = -ly * .04; rig.rotation.z = -lx * .03 - lookV.x * .006;
  const H = parts.Head;
  if (H) {
    nodV += (-nodX * 60 - nodV * 9) * dt; nodX += nodV * dt;
    H.rotation.y = lx * .42 + nodX * .6 - .05;
    H.rotation.x = -ly * .34 + Math.abs(nodX) * .2 + lerp(.12, .05, D);
    H.rotation.z = -lx * .1 - lookV.x * .012 + lerp(.08, .04, D);
    face.look.set(clamp(lx * .9, -1, 1), clamp(ly * .9, -1, 1));
  }
  waveS += ((secNow === "start" ? 1 : 0) - waveS) * (1 - Math.exp(-dt * 5));
  if (parts.ArmL) { parts.ArmL.rotation.x = Math.sin(t * .9) * .05 + lookV.x * .02; parts.ArmL.rotation.z = -lx * .06; }
  if (parts.ArmR) { parts.ArmR.rotation.x = Math.sin(t * .9 + 1.4) * .05 - lookV.x * .02; parts.ArmR.rotation.z = -lx * .06 + waveS * (2.5 + Math.sin(t * 7) * .28); }
  if (parts.Robot) parts.Robot.position.y = Math.sin(t * 1.3) * .012;
  if (parts.Pedestal) parts.Pedestal.visible = D < .5;            // the pedestal stays in the hero

  if (blinkT < 0 && t > nextBlink) blinkT = 0;
  if (blinkT >= 0) { blinkT += dt; face.blink = Math.sin(clamp(blinkT / .22, 0, 1) * Math.PI); if (blinkT > .22) { blinkT = -1; face.blink = 0; nextBlink = t + 2 + Math.random() * 3.5; } }
  drawFace(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
play("power");
trackSection();
requestAnimationFrame(frame);
