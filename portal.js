import { HandLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";

const video = document.getElementById("webcam");
const canvas = document.getElementById("overlay");
const ctx = canvas.getContext("2d");
const beginBtn = document.getElementById("beginBtn");
const startOverlay = document.getElementById("startOverlay");
const errorMsg = document.getElementById("errorMsg");
const themeNameEl = document.getElementById("themeName");

let handLandmarker = null;
let running = false;

// ---------- Color themes ----------
const THEMES = [
  { name: "Ember",   gold: "#ffd166", bright: "#ffe9a8", pink: "#ff5fa8", purple: "#b478ff", cyan: "#ffd9a0" },
  { name: "Glacier", gold: "#00c8ff", bright: "#aee9ff", pink: "#5fa8ff", purple: "#0050ff", cyan: "#9bd4ff" },
  { name: "Crimson", gold: "#ff3b3b", bright: "#ffb3b3", pink: "#ff6a6a", purple: "#c80000", cyan: "#ffb3b3" },
  { name: "Emerald", gold: "#4dffa0", bright: "#c8ffe0", pink: "#7aff8c", purple: "#1aa84d", cyan: "#a0ffb3" },
];

let currentTheme = 0;
let previousTheme = 0;
let themeT = 1.0;

function hexToRgb(hex) {
  const v = hex.replace("#", "");
  return [parseInt(v.slice(0,2),16), parseInt(v.slice(2,4),16), parseInt(v.slice(4,6),16)];
}
function rgbToCss(rgb, alpha = 1) {
  return `rgba(${Math.round(rgb[0])},${Math.round(rgb[1])},${Math.round(rgb[2])},${alpha})`;
}
function lerpRgb(a, b, t) {
  return [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
}
function activeThemeColors() {
  const a = THEMES[previousTheme], b = THEMES[currentTheme];
  const keys = ["gold","bright","pink","purple","cyan"];
  const out = {};
  for (const k of keys) out[k] = lerpRgb(hexToRgb(a[k]), hexToRgb(b[k]), themeT);
  return out;
}

// ---------- Glow helper ----------
// Draws a stroked path multiple times at decreasing opacity + increasing width
// to fake the addWeighted bloom OpenCV gave us for free.
function setGlow(color, radius = 18) {
  ctx.shadowColor = rgbToCss(color, 1);
  ctx.shadowBlur  = radius;
}
function clearGlow() {
  ctx.shadowColor = "transparent";
  ctx.shadowBlur  = 0;
}

// Draw a glowing circle: one wide dim halo pass + one sharp bright pass
function glowCircle(cx, cy, r, color, lineWidth, glowRadius = 18, alpha = 1) {
  if (r <= 0) return;
  // Halo pass — wide, dim
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, 2 * Math.PI);
  ctx.lineWidth   = lineWidth * 3;
  ctx.strokeStyle = rgbToCss(color, 0.15 * alpha);
  clearGlow();
  ctx.stroke();

  // Mid pass
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, 2 * Math.PI);
  ctx.lineWidth   = lineWidth * 1.5;
  ctx.strokeStyle = rgbToCss(color, 0.45 * alpha);
  clearGlow();
  ctx.stroke();

  // Sharp core pass with shadowBlur
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, 2 * Math.PI);
  ctx.lineWidth   = lineWidth;
  ctx.strokeStyle = rgbToCss(color, alpha);
  setGlow(color, glowRadius);
  ctx.stroke();
  clearGlow();
}

// ---------- Gesture helpers ----------
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

function isPalmOpen(lm) {
  const wrist = lm[0];
  const tips = [8,12,16,20], pips = [6,10,14,18];
  let extended = 0;
  for (let i = 0; i < 4; i++) {
    if (dist(lm[tips[i]], wrist) > dist(lm[pips[i]], wrist)) extended++;
  }
  return extended >= 3;
}
function isFist(lm) {
  const wrist = lm[0];
  const tips = [8,12,16,20], pips = [6,10,14,18];
  return tips.every((t, i) => dist(lm[t], wrist) < dist(lm[pips[i]], wrist));
}
function isPointing(lm) {
  const wrist = lm[0];
  const ext = (t, p) => dist(lm[t], wrist) > dist(lm[p], wrist);
  return ext(8,6) && !ext(12,10) && !ext(16,14) && !ext(20,18);
}
function handRotation(lm) {
  const wrist = lm[0], mid = lm[9];
  return Math.atan2(mid.y - wrist.y, mid.x - wrist.x);
}
function pointDirection(lm) {
  const pip = lm[6], tip = lm[8];
  const dx = tip.x - pip.x, dy = tip.y - pip.y;
  const mag = Math.hypot(dx, dy) || 1;
  return [dx/mag, dy/mag];
}

// ---------- Drawing ----------
function drawPortal(cx, cy, radius, angle, theme, big = false) {
  const { gold, bright, pink, purple, cyan } = theme;

  // --- Outermost glyph ring ---
  const r1 = radius + 12;
  glowCircle(cx, cy, r1, gold, 1.5, 10, 0.9);
  for (let i = 0; i < 24; i++) {
    const a = angle * 1.5 + i * (2 * Math.PI / 24);
    drawGlyph(cx, cy, r1, a, bright);
  }

  // --- Main ring — thicker + strong glow ---
  const r2 = radius;
  glowCircle(cx, cy, r2, gold, 5, 22, 1);       // thick glowing core
  glowCircle(cx, cy, r2 + 2, bright, 1.5, 8, 0.9); // bright edge highlight
  for (let i = 0; i < 16; i++) {
    const a = angle + i * (2 * Math.PI / 16);
    glowLine(
      cx + (r2-5)*Math.cos(a), cy + (r2-5)*Math.sin(a),
      cx + (r2+9)*Math.cos(a), cy + (r2+9)*Math.sin(a),
      bright, 2, 10
    );
  }

  // --- Inner decorative ring ---
  const r3 = radius - 18;
  glowCircle(cx, cy, r3, purple, 1.5, 12, 0.85);
  for (let i = 0; i < 20; i += 2) {
    const a = -angle * 1.2 + i * (2 * Math.PI / 20);
    glowLine(
      cx + (r3-2)*Math.cos(a), cy + (r3-2)*Math.sin(a),
      cx + (r3+2)*Math.cos(a), cy + (r3+2)*Math.sin(a),
      pink, 2, 8
    );
  }

  // --- Triangles ---
  const triR = radius - 35;
  if (triR > 10) {
    drawTriangle(cx, cy, triR, angle*0.8 - Math.PI/2, pink);
    drawTriangle(cx, cy, triR, -angle*0.8 + Math.PI/2, purple);
  }

  // --- Inner ring ---
  const r4 = radius - 50;
  if (r4 > 8) {
    glowCircle(cx, cy, r4, bright, 1.5, 10, 0.9);
    for (let i = 0; i < 8; i++) {
      const a = angle*2 + i*(2*Math.PI/8);
      glowLine(
        cx + (r4-6)*Math.cos(a), cy + (r4-6)*Math.sin(a),
        cx + (r4+2)*Math.cos(a), cy + (r4+2)*Math.sin(a),
        cyan, 1.5, 8
      );
    }
  }

  // --- Core ---
  const coreR = Math.max(4, r4 - 18);
  glowCircle(cx, cy, coreR, gold, 2.5, 14, 1);
  glowCircle(cx, cy, Math.max(2, coreR-6), bright, 1.5, 8, 0.9);

  // --- Big/fusion extra rings ---
  if (big) {
    const rE1 = radius + 25, rE2 = radius + 40;
    glowCircle(cx, cy, rE1, bright, 2.5, 14, 0.8);
    glowCircle(cx, cy, rE2, pink, 1.5, 10, 0.7);
    for (let i = 0; i < 28; i++) {
      const a = angle*2 + i*(2*Math.PI/28);
      glowLine(
        cx + (rE1-3)*Math.cos(a), cy + (rE1-3)*Math.sin(a),
        cx + (rE1+6)*Math.cos(a), cy + (rE1+6)*Math.sin(a),
        cyan, 1.5, 8
      );
    }
  }
}

function glowLine(x1, y1, x2, y2, color, lineWidth, glowRadius = 10) {
  // Halo
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
  ctx.lineWidth   = lineWidth * 3;
  ctx.strokeStyle = rgbToCss(color, 0.12);
  clearGlow();
  ctx.stroke();
  // Core
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
  ctx.lineWidth   = lineWidth;
  ctx.strokeStyle = rgbToCss(color, 0.9);
  setGlow(color, glowRadius);
  ctx.stroke();
  clearGlow();
}

function drawGlyph(cx, cy, r, angle, color) {
  const x = cx + r*Math.cos(angle), y = cy + r*Math.sin(angle);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.strokeStyle = rgbToCss(color, 0.85);
  ctx.lineWidth = 1.5;
  setGlow(color, 6);
  ctx.arc(0, 0, 5, 0, Math.PI);
  ctx.stroke();
  clearGlow();
  ctx.restore();
}

function drawTriangle(cx, cy, r, baseAngle, color) {
  const pts = [];
  for (let i = 0; i < 3; i++) {
    const a = baseAngle + i*(2*Math.PI/3);
    pts.push([cx + r*Math.cos(a), cy + r*Math.sin(a)]);
  }
  ctx.beginPath();
  ctx.moveTo(...pts[0]);
  ctx.lineTo(...pts[1]);
  ctx.lineTo(...pts[2]);
  ctx.closePath();
  ctx.strokeStyle = rgbToCss(color, 0.9);
  ctx.lineWidth = 1.5;
  setGlow(color, 10);
  ctx.stroke();
  clearGlow();
}

function circlePath(cx, cy, r) {
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(0,r), 0, 2*Math.PI);
}

function drawChargeRing(x, y, charge, theme) {
  if (charge <= 0) return;
  const progress = Math.min(1, charge/40);
  const r = 20 + progress*50;
  const color = progress < 1 ? theme.pink : theme.bright;

  glowCircle(x, y, r, color, 2 + progress*4, 18, 0.9);
  glowCircle(x, y, r*0.6, theme.bright, 2, 10, 0.8);

  ctx.beginPath();
  ctx.strokeStyle = rgbToCss(theme.bright, 1);
  ctx.lineWidth = 3;
  setGlow(theme.bright, 14);
  ctx.arc(x, y, r-6, -Math.PI/2, -Math.PI/2 + 2*Math.PI*progress);
  ctx.stroke();
  clearGlow();

  for (let i = 0; i < 8; i++) {
    const a = charge*0.3 + i*(2*Math.PI/8);
    const outer = r+15, inner = r - progress*25;
    glowLine(x+outer*Math.cos(a), y+outer*Math.sin(a), x+inner*Math.cos(a), y+inner*Math.sin(a), theme.pink, 2, 8);
  }
  if (progress >= 1) {
    const pr = r + 10 + 5*Math.sin(charge*0.5);
    glowCircle(x, y, pr, theme.gold, 1.5, 10, 0.9);
  }
}

function drawProjectile(x, y, theme) {
  setGlow(theme.bright, 20);
  ctx.fillStyle = rgbToCss(theme.bright, 1);
  ctx.beginPath(); ctx.arc(x, y, 14, 0, 2*Math.PI); ctx.fill();
  clearGlow();
  glowCircle(x, y, 20, theme.pink, 3, 14, 0.9);
  glowCircle(x, y, 26, theme.gold, 2, 10, 0.8);
}

function drawExplosion(x, y, r, alpha, theme) {
  glowCircle(x, y, r, theme.bright, 3, 18, alpha);
  glowCircle(x, y, r*0.7, theme.pink, 2, 12, alpha);
  for (let i = 0; i < 12; i++) {
    const a = i*(2*Math.PI/12);
    glowLine(x+r*0.5*Math.cos(a), y+r*0.5*Math.sin(a), x+r*1.3*Math.cos(a), y+r*1.3*Math.sin(a), theme.bright, 2, 10);
  }
}

function drawFistCharge(x, y, charge, theme) {
  if (charge <= 0) return;
  const progress = Math.min(1, charge/40);
  const color = progress < 1 ? theme.pink : theme.bright;
  const baseR = 25 + progress*20;
  const pulse = 4*Math.sin(charge*0.4);
  const r = baseR + pulse;

  glowCircle(x, y, r, color, 2.5, 18, 0.9);
  glowCircle(x, y, r*0.7, theme.bright, 1.5, 10, 0.7);

  const sparkCount = 3 + Math.floor(progress*5);
  for (let i = 0; i < sparkCount; i++) {
    const a = charge*0.2 + i*(2*Math.PI/sparkCount);
    const sx = x + (r+8)*Math.cos(a), sy = y + (r+8)*Math.sin(a);
    setGlow(theme.bright, 10);
    ctx.fillStyle = rgbToCss(theme.bright, 0.9);
    ctx.beginPath(); ctx.arc(sx, sy, 2+progress*2, 0, 2*Math.PI); ctx.fill();
    clearGlow();
  }
  if (progress >= 1) {
    const outerR = r + 12 + 3*Math.sin(charge*0.6);
    glowCircle(x, y, outerR, theme.gold, 1.5, 10, 0.9);
  }
}

// ---------- State ----------
let spin = 0;
let projectiles = [];
let explosions = [];
let chargeLevel = 0;
let wasFist = false;
let fistCharge = 0;
let fistOpenCooldown = 0;
let splitRings = [];
let flashIntensity = 0;
let prevWristX = null;
let swipeCooldown = 0;

// ---------- DPI-aware canvas resize ----------
// FIX: scale canvas to devicePixelRatio so Retina/HiDPI screens render sharply
function resizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  const w = window.innerWidth;
  const h = window.innerHeight;

  // Physical pixel size
  canvas.width  = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);

  // CSS display size stays the same
  canvas.style.width  = w + "px";
  canvas.style.height = h + "px";

  // Scale all drawing operations up by dpr
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resizeCanvas);

async function setupCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
  video.srcObject = stream;
  return new Promise((resolve) => {
    video.onloadedmetadata = () => resolve();
  });
}

async function setupHandLandmarker() {
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
  );
  handLandmarker = await HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
      delegate: "GPU"
    },
    runningMode: "VIDEO",
    numHands: 2
  });
}

function toPixel(lm, w, h) {
  return { x: lm.x * w, y: lm.y * h, z: lm.z };
}

let lastTime = -1;

function renderLoop() {
  if (!running) return;

  // Use CSS pixel dimensions for all coordinate math
  const w = window.innerWidth;
  const h = window.innerHeight;

  // Reset transform each frame (resizeCanvas sets it, but be safe)
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const now = performance.now();
  let results = null;
  if (video.currentTime !== lastTime) {
    lastTime = video.currentTime;
    results = handLandmarker.detectForVideo(video, now);
  }

  spin = now / 1000 * 1.2;
  themeT = Math.min(1, themeT + 0.04);
  const theme = activeThemeColors();
  themeNameEl.textContent = THEMES[currentTheme].name;

  if (results && results.landmarks && results.landmarks.length > 0) {
    const handsData = results.landmarks.map(lm => lm.map(p => toPixel(p, w, h)));
    const openPalms = [];

    for (const lm of handsData) {
      if (isPalmOpen(lm)) {
        const palm = lm[9], wrist = lm[0];
        const handSize = dist(palm, wrist);
        openPalms.push({ x: palm.x, y: palm.y, size: handSize, angle: handRotation(lm) });
      }
    }

    if (swipeCooldown > 0) swipeCooldown--;
    const wristX = handsData[0][0].x;
    if (prevWristX !== null && swipeCooldown === 0) {
      const dx = wristX - prevWristX;
      if (Math.abs(dx) > w * 0.04) {
        previousTheme = currentTheme;
        currentTheme = (currentTheme + 1) % THEMES.length;
        themeT = 0;
        swipeCooldown = 20;
      }
    }
    prevWristX = wristX;

    let cx = w/2, cy = h/2, radius = 100;

    if (openPalms.length === 2) {
      const [p1, p2] = openPalms;
      const r1 = Math.max(40, Math.min(p1.size*1.8, 200));
      const r2 = Math.max(40, Math.min(p2.size*1.8, 200));
      const distBetween = Math.hypot(p2.x-p1.x, p2.y-p1.y);
      const fusionThreshold = (r1+r2)*0.6;

      if (distBetween < fusionThreshold) {
        cx = (p1.x+p2.x)/2; cy = (p1.y+p2.y)/2;
        radius = Math.max(60, Math.min((r1+r2)/2*1.3, 320));
        const totalAngle = spin*3 + (p1.angle+p2.angle)/2;
        drawPortal(cx, cy, radius, totalAngle, theme, true);
      } else {
        drawPortal(p1.x, p1.y, r1, spin*1.5+p1.angle, theme);
        drawPortal(p2.x, p2.y, r2, spin*1.5+p2.angle, theme);
        cx = p1.x; cy = p1.y; radius = r1;
      }
    } else if (openPalms.length === 1) {
      const p = openPalms[0];
      radius = Math.max(40, Math.min(p.size*1.8, 200));
      cx = p.x; cy = p.y;
      drawPortal(cx, cy, radius, spin+p.angle, theme);
    }

    let pointingNow = false;
    for (const lm of handsData) {
      if (isPointing(lm)) {
        pointingNow = true;
        const tip = lm[8];
        chargeLevel = Math.min(40, chargeLevel + 1);
        drawChargeRing(tip.x, tip.y, chargeLevel, theme);
        if (chargeLevel >= 40) {
          const [dx, dy] = pointDirection(lm);
          const speed = 22;
          projectiles.push({ x: tip.x, y: tip.y, vx: dx*speed, vy: dy*speed, life: 35, theme: currentTheme });
          chargeLevel = 0;
          flashIntensity = 1.0;
        }
        break;
      }
    }
    if (!pointingNow) chargeLevel = Math.max(0, chargeLevel - 3);

    const currentlyFist = isFist(handsData[0]);
    const palm0 = handsData[0][9];
    if (currentlyFist) {
      fistCharge = Math.min(40, fistCharge + 1);
      drawFistCharge(palm0.x, palm0.y, fistCharge, theme);
    }
    if (wasFist && !currentlyFist && fistOpenCooldown === 0 && splitRings.length === 0) {
      const chargeRatio = fistCharge/40;
      const numRings = chargeRatio < 0.5 ? 3 : 5;
      const travelDist = 100 + chargeRatio*150;
      for (let i = 0; i < numRings; i++) {
        const angleOffset = i*(2*Math.PI/numRings);
        explosions.push({
          x: palm0.x + travelDist*Math.cos(angleOffset),
          y: palm0.y + travelDist*Math.sin(angleOffset),
          r: 10, maxR: 70, life: 18, theme: currentTheme
        });
      }
      if (chargeRatio >= 1) flashIntensity = 1.0;
      fistCharge = 0;
      fistOpenCooldown = 30;
    } else if (!currentlyFist) {
      fistCharge = Math.max(0, fistCharge - 2);
    }
    wasFist = currentlyFist;
    if (fistOpenCooldown > 0) fistOpenCooldown--;
  } else {
    prevWristX = null;
    chargeLevel = Math.max(0, chargeLevel - 3);
  }

  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    drawProjectile(p.x - p.vx*0.5, p.y - p.vy*0.5, activeThemeColors());
    p.x += p.vx; p.y += p.vy; p.life--;
    const hitEdge = p.x < 0 || p.x > w || p.y < 0 || p.y > h;
    if (p.life <= 0 || hitEdge) {
      explosions.push({ x: p.x, y: p.y, r: 10, maxR: 90, life: 18, theme: p.theme });
      projectiles.splice(i, 1);
      continue;
    }
    drawProjectile(p.x, p.y, colorsFromTheme(p.theme));
  }

  for (let i = explosions.length - 1; i >= 0; i--) {
    const e = explosions[i];
    e.r += (e.maxR - e.r) * 0.2;
    e.life--;
    if (e.life <= 0) { explosions.splice(i, 1); continue; }
    const alpha = e.life/18;
    drawExplosion(e.x, e.y, e.r, alpha, colorsFromTheme(e.theme));
  }

  if (flashIntensity > 0) {
    ctx.fillStyle = `rgba(255,255,255,${flashIntensity*0.45})`;
    ctx.fillRect(0, 0, w, h);
    flashIntensity = Math.max(0, flashIntensity - 0.15);
  }

  requestAnimationFrame(renderLoop);
}

function colorsFromTheme(idx) {
  const t = THEMES[idx];
  return {
    gold: hexToRgb(t.gold), bright: hexToRgb(t.bright),
    pink: hexToRgb(t.pink), purple: hexToRgb(t.purple), cyan: hexToRgb(t.cyan)
  };
}

beginBtn.addEventListener("click", async () => {
  beginBtn.disabled = true;
  beginBtn.textContent = "Loading...";
  try {
    resizeCanvas();
    await setupCamera();
    await setupHandLandmarker();
    running = true;
    startOverlay.classList.add("hidden");
    renderLoop();
  } catch (err) {
    console.error(err);
    errorMsg.textContent = "Camera or model failed to load: " + err.message;
    beginBtn.disabled = false;
    beginBtn.textContent = "Begin";
  }
});
