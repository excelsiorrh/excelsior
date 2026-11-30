// VEXA landing: one fixed stage, three sections switched by scroll (wheel / touch / keys / the scroll button).
// The robot is our own Blender model (blender/robot.py -> models/robot.glb) rendered live with three.js, so the head can track the
// cursor, the camera can fly between section poses and the face screen can switch between eyes, a blink and a quote glyph.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const Q = new URLSearchParams(location.search);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/* =================================================================== three.js stage */
const canvas = $("#gl");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(Math.max(devicePixelRatio, 1.5), 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color("#0b0b0f");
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
scene.environmentIntensity = 0.55;
const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 100);

const key = new THREE.DirectionalLight("#fff1e6", 2.1); key.position.set(-4, 7, 6); scene.add(key);
key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.025;
Object.assign(key.shadow.camera, { left: -3, right: 3, top: 4.5, bottom: -1, near: 1, far: 20 }); key.shadow.camera.updateProjectionMatrix();
const rim = new THREE.DirectionalLight("#f3f1ff", 1.3); rim.position.set(5, 4, -5); scene.add(rim);
const fill = new THREE.DirectionalLight("#ffd9c4", 0.5); fill.position.set(4, 1, 5); scene.add(fill);
const under = new THREE.PointLight("#7a5cff", 0, 6, 2); under.position.set(0, 2.2, 1.4); scene.add(under);

const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));   // MSAA: no jagged edges
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.24, 0.3, 0.93); composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ---------- face screen: a canvas the robot "draws" on ---------- */
const SC = document.createElement("canvas"); SC.width = 640; SC.height = 516;
const sx = SC.getContext("2d");
const screenTex = new THREE.CanvasTexture(SC); screenTex.colorSpace = THREE.SRGBColorSpace; screenTex.anisotropy = 4;
const face = { mode: "eyes", blink: 0, look: new THREE.Vector2(), glitch: 0, quoteIn: 0 };
function drawFace(t) {
  const W = SC.width, H = SC.height;
  sx.fillStyle = "#07080a"; sx.fillRect(0, 0, W, H);
  const g = sx.createRadialGradient(W * .5, H * .45, 10, W * .5, H * .5, W * .7); g.addColorStop(0, "rgba(40,44,52,.55)"); g.addColorStop(1, "rgba(0,0,0,0)");
  sx.fillStyle = g; sx.fillRect(0, 0, W, H);
  sx.strokeStyle = "rgba(120,130,150,.09)"; sx.lineWidth = 2;               // faint pixel grid, like a small LCD
  for (let x = 40; x < W; x += 64) { sx.beginPath(); sx.moveTo(x, 0); sx.lineTo(x, H); sx.stroke(); }
  for (let y = 34; y < H; y += 64) { sx.beginPath(); sx.moveTo(0, y); sx.lineTo(W, y); sx.stroke(); }
  sx.save(); sx.translate(W / 2, H / 2);
  if (face.glitch > 0) sx.translate((Math.random() - .5) * 26 * face.glitch, 0);
  sx.fillStyle = "#fff"; sx.shadowColor = "rgba(255,255,255,.65)"; sx.shadowBlur = 18;
  const q = face.quoteIn;
  if (q < 1) {                                                               // eyes
    const a = 1 - q, lx = face.look.x * 46, ly = -face.look.y * 34, open = 1 - face.blink;
    for (const s of [-1, 1]) {
      const cx = s * 66 + lx, cy = ly, r = 40 * (0.5 + .5 * a);
      sx.globalAlpha = a;
      if (open < .18) { sx.fillRect(cx - r, cy - 5, r * 2, 10); }            // closed: a dash
      else { sx.beginPath(); sx.ellipse(cx, cy, r, r * open, 0, 0, Math.PI * 2); sx.fill(); }
    }
    sx.globalAlpha = 1;
  }
  if (q > 0) {                                                               // quote glyph
    sx.globalAlpha = q; const s = .7 + .3 * q; sx.scale(s, s); sx.rotate(Math.PI); sx.translate(10, -40);   // opening quote: the 99 glyph turned over
    for (const ox of [-78, 52]) {
      sx.beginPath(); sx.roundRect(ox, -18, 70, 104, 8); sx.fill();
      sx.beginPath(); sx.moveTo(ox + 70, -18); sx.lineTo(ox + 70, -38); sx.quadraticCurveTo(ox + 52, -118, ox + 4, -122); sx.lineTo(ox + 4, -92); sx.quadraticCurveTo(ox + 30, -84, ox + 30, -18); sx.closePath(); sx.fill();
    }
    sx.globalAlpha = 1;
  }
  sx.restore();
  if (face.glitch > 0) {                                                     // scan tear while switching
    for (let i = 0; i < 6; i++) { sx.fillStyle = `rgba(255,255,255,${.08 * face.glitch})`; sx.fillRect(0, Math.random() * H, W, 2 + Math.random() * 10); }
  }
  screenTex.needsUpdate = true;
}

/* ---------- bezel: conic rainbow, emissive ---------- */
function bezelTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 512; const x = c.getContext("2d");
  const g = x.createConicGradient(-Math.PI * .02, 256, 256);
  [[0, "#ff4d4d"], [.1, "#ff7a3a"], [.22, "#ffc53d"], [.32, "#e8e64a"], [.42, "#6fe07a"], [.52, "#3ee0c8"], [.62, "#3ccfff"], [.72, "#4a7bff"], [.82, "#7a5cff"], [.9, "#a24cff"], [1, "#ff4d4d"]].forEach(([o, col]) => g.addColorStop(o, col));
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
    if (n === "Plastic") { o.material.color.set("#9a8f86"); Object.assign(o.material, { roughness: .5 }); }
    if (n === "Dark" || n === "Joint") { o.material.color.set(n === "Dark" ? "#222120" : "#2c2b2a"); o.material.roughness = .42; }
    if (n === "Pedestal") o.material.color.set("#141417");
    if (n === "Bezel") o.material = new THREE.MeshStandardMaterial({ map: bezelTexture(), roughness: .3, metalness: 0 });
    if (n === "Screen") o.material = new THREE.MeshStandardMaterial({ color: "#000", emissiveMap: screenTex, emissive: "#fff", emissiveIntensity: 1, roughness: .5, metalness: 0, envMapIntensity: .15 });
    if (n === "Led") {
      const col = { Led0: "#ff7ad9", Led1: "#43e7ff", Led2: "#ff9d5c", AntennaTip: "#cfc8ff" }[o.name] || "#fff";
      o.material = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: o.name === "AntennaTip" ? .35 : 2.2 });
    }
  });
  // the bezel's map doubles as its glow: emissive from the same gradient
  const bz = parts.Bezel; if (bz) { bz.material.emissiveMap = bz.material.map; bz.material.emissive = new THREE.Color("#fff"); bz.material.emissiveIntensity = .32; }
  if (parts.Screen) parts.Screen.position.z += 0.02;           // lift the glass off the shell face (no z-fighting)
  rig.add(root);
  document.body.classList.add("ready");
});

/* ---------- section poses ---------- */
// cam: camera position, tgt: look-at, yaw: robot turn, head: [yaw, pitch, roll] base pose, x: robot shift
const POSES = [
  { cam: [2.4, 3.7, 13.6], tgt: [0.3, 1.9, 0], yaw: -0.62, head: [-0.34, 0.3, 0.2], x: 0.15 },
  { cam: [0.0, 2.9, 8.1], tgt: [0.0, 3.02, 0], yaw: 0.0, head: [0, 0, 0], x: 0 },
  { cam: [0.0, 2.62, 7.9], tgt: [0.0, 2.66, 0], yaw: 0.06, head: [0.06, 0.02, 0], x: 0 },
];
const poseAt = (p) => {
  const i = clamp(Math.floor(p), 0, POSES.length - 2), t = ease(clamp(p - i, 0, 1)), a = POSES[i], b = POSES[i + 1];
  const mix = (k) => a[k].map((v, j) => lerp(v, b[k][j], t));
  return { cam: mix("cam"), tgt: mix("tgt"), yaw: lerp(a.yaw, b.yaw, t), head: mix("head"), x: lerp(a.x, b.x, t) };
};

/* =================================================================== section control */
const secs = $$(".sec");
const N = secs.length;
let cur = Math.min(N - 1, +(Q.get("s") || 0)), lock = 0, prog = cur, progV = 0;
function go(n) {
  n = clamp(n, 0, N - 1); if (n === cur || performance.now() < lock) return;
  const prev = cur; cur = n; lock = performance.now() + 1400;
  secs[prev].classList.remove("on"); secs[prev].classList.add("leave");
  setTimeout(() => secs[prev].classList.remove("leave"), 700);
  setTimeout(() => enter(n), 620);
  document.body.dataset.s = n;
  $("#raillabel").style.opacity = 0;
  setTimeout(() => { $("#raillabel").textContent = secs[n].dataset.label; $("#raillabel").style.opacity = 1; }, 300);
  glitch(n === 2 ? "quote" : "eyes");
}
function enter(n) {
  secs[n].classList.add("on");
  if (n === 1) scrambleAll();
}
addEventListener("wheel", (e) => { if (Math.abs(e.deltaY) > 8) go(cur + Math.sign(e.deltaY)); }, { passive: true });
let ty = null;
addEventListener("touchstart", (e) => { ty = e.touches[0].clientY; }, { passive: true });
addEventListener("touchend", (e) => { if (ty === null) return; const d = ty - e.changedTouches[0].clientY; if (Math.abs(d) > 40) go(cur + Math.sign(d)); ty = null; });
addEventListener("keydown", (e) => {
  if (["ArrowDown", "PageDown", " "].includes(e.key)) go(cur + 1);
  if (["ArrowUp", "PageUp"].includes(e.key)) go(cur - 1);
  if (cur === 2 && e.key === "ArrowRight") review(1);
  if (cur === 2 && e.key === "ArrowLeft") review(-1);
});
$("#scrollbtn").addEventListener("click", (e) => { e.preventDefault(); go(1); });
$("#annx").addEventListener("click", () => document.body.classList.add("noann"));

// mark reveal targets (staggered)
const REVEAL = { 0: [".prompt", ".feats", ".kick", ".w1", ".w2", ".hsub", ".scroll"], 1: [".tabs", ".dd"], 2: [".rtop", ".rq", ".try", ".arrows", ".rnext"] };
for (const [i, list] of Object.entries(REVEAL)) list.forEach((s, k) => { const el = secs[i].querySelector(s); if (el) { el.classList.add("rv"); el.style.transitionDelay = `${k * 70}ms`; } });

/* ---------- hero: prompt typing ---------- */
const PROMPTS = ["Create a smart contract for a token named VEXA on Robinhood Chain.", "Explain what a smart contract does in simple terms.", "How do I bridge ETH to Robinhood Chain?", "Audit this contract for reentrancy bugs.", "Chart BTC against the stock tokens this week."];
(async function typeLoop() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let i = 0;
  for (;;) {
    const t = PROMPTS[i % PROMPTS.length]; $("#pnext").textContent = PROMPTS[(i + 1) % PROMPTS.length];
    for (let k = 0; k <= t.length; k++) { $("#ptext").textContent = t.slice(0, k); await sleep(reduce ? 0 : 26 + Math.random() * 30); }
    await sleep(2600);
    for (let k = t.length; k >= 0; k -= 3) { $("#ptext").textContent = t.slice(0, k); await sleep(reduce ? 0 : 10); }
    i++;
  }
})();

/* ---------- product: sliding tabs ---------- */
const TABS = ["Blockchain & market analytics", "Code auditor", "Chart & technical analysis", "Smart contract generator", "AI trading assistant", "News & sentiment", "Token research", "Wallet insights"];
const track = $("#track");
const tabEls = TABS.map((t, i) => { const d = document.createElement("div"); d.innerHTML = `<span class="n">${String(i + 1).padStart(2, "0")}</span><span class="t">${t.toUpperCase()}</span>`; track.appendChild(d); return d; });
let tab = 0;
function placeTabs() {
  const w = tabEls[0].offsetWidth || innerWidth * .33;
  tabEls.forEach((d, i) => { d.style.transform = `translateX(${(i - tab) * w}px)`; d.classList.toggle("act", i === tab); });
}
placeTabs(); addEventListener("resize", placeTabs);
setInterval(() => { if (cur !== 1) return; tab = (tab + 1) % TABS.length; placeTabs(); nod(.06); }, 2600);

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
function scrambleAll() { $$("[data-scramble]").forEach((el, i) => setTimeout(() => scramble(el), i * 160)); }

/* ---------- reviews ---------- */
const REVIEWS = [
  { name: "Mara Voss", ini: "MV", role: "FOUNDER OF NORTHLINE LABS", q: "“Smart contract auditing has always been a bottleneck for our startups. VEXA solves this problem in seconds.”", small: "" },
  { name: "Theo Lindqvist", ini: "TL", role: "PARTNER AT FIELDSTONE", q: "VEXA is a vital asset for Web3 investors, simplifying the research process effortlessly.", small: "It provides comprehensive research, real-time monitoring and intuitive navigation. Highly recommended." },
  { name: "Ines Carvalho", ini: "IC", role: "LEAD DEV AT HALCYON", q: "“VEXA helped me go from idea to a working contract in an afternoon.”", small: "Clear answers, real code, and it explains every line it writes." },
];
let rv = 0;
function paintReview(swap) {
  const r = REVIEWS[rv], n = REVIEWS[(rv + 1) % REVIEWS.length];
  const set = () => {
    $("#rnum").textContent = String(rv + 1).padStart(2, "0"); $("#rname").textContent = r.name; $("#rav").textContent = r.ini; $("#rrole").textContent = r.role; $("#rquote").textContent = r.q;
    $("#rnum2").textContent = String(((rv + 1) % REVIEWS.length) + 1).padStart(2, "0"); $("#rquote2").textContent = n.q.replace(/[“”]/g, ""); $("#rsmall2").textContent = n.small;
  };
  if (!swap) return set();
  const els = [$("#rquote"), $(".who"), $("#rrole"), $(".rnext")];
  els.forEach((e) => { e.classList.add("swap", "out"); });
  setTimeout(() => { set(); els.forEach((e) => { e.classList.remove("out"); e.classList.add("pre"); }); requestAnimationFrame(() => requestAnimationFrame(() => els.forEach((e) => e.classList.remove("pre")))); }, 380);
}
function review(d) { rv = (rv + d + REVIEWS.length) % REVIEWS.length; paintReview(true); nod(d * .18); glitch("quote"); }
$("#next").addEventListener("click", () => review(1));
$("#prev").addEventListener("click", () => review(-1));
paintReview(false);

/* =================================================================== robot motion */
const mouse = new THREE.Vector2(), mouseS = new THREE.Vector2();
addEventListener("pointermove", (e) => { mouse.set((e.clientX / innerWidth) * 2 - 1, -((e.clientY / innerHeight) * 2 - 1)); });
let nodV = 0, nodX = 0;
function nod(a) { nodV += a * 6; }
function glitch(mode) {
  face.glitch = 1; face.target = mode;
}
let nextBlink = 1.5, blinkT = -1;

function size() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); composer.setSize(w, h); bloom.setSize(w, h);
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
  mouseS.lerp(mouse, 1 - Math.exp(-dt * 4));

  camPos.set(...P.cam); camTgt.set(...P.tgt);
  camPos.x += mouseS.x * .12; camPos.y += mouseS.y * .06;           // a touch of parallax
  camera.position.copy(camPos); camera.lookAt(camTgt);

  rig.position.x = P.x; rig.rotation.y = P.yaw + Math.sin(t * .4) * .02;
  const hero = clamp(1 - prog, 0, 1);
  const H = parts.Head;
  if (H) {
    // hero: the head wanders on its own (looks down at the prompt, then around); later sections: it follows the cursor
    const wander = [Math.sin(t * .55) * .28 - .05, Math.sin(t * .37 + 1) * .12, Math.sin(t * .45) * .1];
    const follow = [mouseS.x * .5, -mouseS.y * .3, -mouseS.x * .06];
    nodV += (-nodX * 60 - nodV * 9) * dt; nodX += nodV * dt;
    H.rotation.y = P.head[0] + lerp(follow[0], wander[0], hero) + nodX * .6;
    H.rotation.x = P.head[1] + lerp(follow[1], wander[1], hero) + Math.abs(nodX) * .2;
    H.rotation.z = P.head[2] + lerp(follow[2], wander[2], hero);
    face.look.set(clamp(mouseS.x * (1 - hero), -1, 1), clamp(mouseS.y * (1 - hero), -1, 1));
  }
  if (parts.ArmL) parts.ArmL.rotation.x = Math.sin(t * .9) * .05;
  if (parts.ArmR) parts.ArmR.rotation.x = Math.sin(t * .9 + 1.4) * .05 + hero * .1;
  if (parts.Robot) parts.Robot.position.y = Math.sin(t * 1.3) * .012;

  // face: blink, glitch, eyes <-> quote
  if (blinkT < 0 && t > nextBlink) blinkT = 0;
  if (blinkT >= 0) { blinkT += dt; face.blink = Math.sin(clamp(blinkT / .22, 0, 1) * Math.PI); if (blinkT > .22) { blinkT = -1; face.blink = 0; nextBlink = t + 2 + Math.random() * 3.5; } }
  face.glitch = Math.max(0, face.glitch - dt * 2.4);
  const wantQuote = cur === 2 ? 1 : 0;
  face.quoteIn += (wantQuote - face.quoteIn) * (1 - Math.exp(-dt * 7));
  drawFace(t);


  composer.render();
  requestAnimationFrame(frame);
}

/* ---------- start ---------- */
document.body.dataset.s = cur;
$("#raillabel").textContent = secs[cur].dataset.label;
setTimeout(() => enter(cur), 150);
requestAnimationFrame(frame);
