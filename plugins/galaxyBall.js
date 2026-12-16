/**
 * galaxyBall.js — Pelota con brillos de galaxia para node-haxball-client
 *
 * Módulo autocontenido para PIXI (v7 y v8). No depende de nada del cliente:
 * dibuja sus propias texturas con canvas 2D, así que no hay assets que cargar.
 *
 * USO (en src/features/game/renderer.js):
 *
 *   import { createGalaxyBall } from "./galaxyBall.js";
 *
 *   // 1) Una sola vez, cuando creás el stage/contenedor del mundo:
 *   const galaxy = createGalaxyBall(PIXI, { intensity: 1 });
 *   worldContainer.addChild(galaxy.container);   // encima de la pelota
 *
 *   // 2) En cada frame, después de calcular la posición de la pelota:
 *   //    (x, y en coordenadas del mundo, radius = radio de la pelota, vx/vy opcionales)
 *   galaxy.update(deltaSeconds, ball.x, ball.y, ball.radius, ball.xspeed, ball.yspeed);
 *
 *   // 3) Al salir de la sala / destruir el renderer:
 *   galaxy.destroy();
 *
 * Si la pelota no existe en un frame (sala sin juego), llamá galaxy.setVisible(false).
 */

const TAU = Math.PI * 2;

const DEFAULTS = {
  intensity: 1,          // 0..2 — multiplica el brillo general
  sparkleCount: 26,      // estrellitas orbitando
  nebula: true,          // disco de galaxia sobre la pelota
  halo: true,            // aura suave alrededor
  trail: true,           // estela de polvo estelar al ir rápido
  trailMinSpeed: 2.2,    // velocidad (unidades de Haxball/frame) para empezar la estela
  palette: [0x8f6bff, 0x4fa3ff, 0xff6bd6, 0x7cf4ff],
};

// ---------- utilidades ----------

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpColor(c1, c2, t) {
  const r = lerp((c1 >> 16) & 255, (c2 >> 16) & 255, t) | 0;
  const g = lerp((c1 >> 8) & 255, (c2 >> 8) & 255, t) | 0;
  const b = lerp(c1 & 255, c2 & 255, t) | 0;
  return (r << 16) | (g << 8) | b;
}

function paletteAt(palette, t) {
  const n = palette.length;
  const f = ((t % n) + n) % n;
  const i = Math.floor(f);
  return lerpColor(palette[i], palette[(i + 1) % n], f - i);
}

function canvasTexture(PIXI, size, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d"), size);
  return PIXI.Texture.from(canvas);
}

// ---------- texturas generadas ----------

function makeGlowTexture(PIXI) {
  return canvasTexture(PIXI, 128, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.25, "rgba(255,255,255,0.55)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, s, s);
  });
}

function makeStarTexture(PIXI) {
  return canvasTexture(PIXI, 64, (g, s) => {
    const c = s / 2;
    // núcleo luminoso
    const core = g.createRadialGradient(c, c, 0, c, c, c * 0.45);
    core.addColorStop(0, "rgba(255,255,255,1)");
    core.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = core;
    g.fillRect(0, 0, s, s);
    // estrella de 4 puntas
    g.fillStyle = "#fff";
    g.beginPath();
    g.moveTo(c, 1);
    g.quadraticCurveTo(c, c, s - 1, c);
    g.quadraticCurveTo(c, c, c, s - 1);
    g.quadraticCurveTo(c, c, 1, c);
    g.quadraticCurveTo(c, c, c, 1);
    g.fill();
  });
}

function makeNebulaTexture(PIXI, palette) {
  return canvasTexture(PIXI, 256, (g, s) => {
    const c = s / 2;
    g.save();
    g.beginPath();
    g.arc(c, c, c - 1, 0, TAU);
    g.clip();

    // fondo espacial
    const bg = g.createRadialGradient(c, c, 0, c, c, c);
    bg.addColorStop(0, "#2a1458");
    bg.addColorStop(0.6, "#160a38");
    bg.addColorStop(1, "#0a0620");
    g.fillStyle = bg;
    g.fillRect(0, 0, s, s);

    // nubes de color (brazos de la galaxia)
    const hex = (n) => "#" + n.toString(16).padStart(6, "0");
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU * 1.6;
      const d = 18 + (i / 9) * (c * 0.62);
      const x = c + Math.cos(a) * d;
      const y = c + Math.sin(a) * d;
      const r = 38 + (i % 3) * 14;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      const col = hex(palette[i % palette.length]);
      gr.addColorStop(0, col + "aa");
      gr.addColorStop(1, col + "00");
      g.fillStyle = gr;
      g.fillRect(0, 0, s, s);
    }

    // centro brillante
    const core = g.createRadialGradient(c, c, 0, c, c, c * 0.35);
    core.addColorStop(0, "rgba(255,240,255,0.95)");
    core.addColorStop(1, "rgba(255,240,255,0)");
    g.fillStyle = core;
    g.fillRect(0, 0, s, s);

    // estrellitas fijas (determinístico para que no cambie entre cargas)
    let seed = 1337;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    g.fillStyle = "#fff";
    for (let i = 0; i < 70; i++) {
      const a = rnd() * TAU;
      const d = Math.sqrt(rnd()) * c;
      g.globalAlpha = 0.35 + rnd() * 0.65;
      const r = rnd() < 0.15 ? 2.2 : 1.1;
      g.beginPath();
      g.arc(c + Math.cos(a) * d, c + Math.sin(a) * d, r, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
    g.restore();
  });
}

// ---------- módulo principal ----------

export function createGalaxyBall(PIXI, options = {}) {
  const cfg = { ...DEFAULTS, ...options };
  const ADD = PIXI.BLEND_MODES ? PIXI.BLEND_MODES.ADD : "add";

  const glowTex = makeGlowTexture(PIXI);
  const starTex = makeStarTexture(PIXI);
  const nebulaTex = cfg.nebula ? makeNebulaTexture(PIXI, cfg.palette) : null;

  const container = new PIXI.Container();
  // la estela vive en coordenadas del mundo (se compensa la posición del contenedor)
  const trailLayer = new PIXI.Container();
  const bodyLayer = new PIXI.Container();
  container.addChild(trailLayer, bodyLayer);

  // halo
  let halo = null;
  if (cfg.halo) {
    halo = new PIXI.Sprite(glowTex);
    halo.anchor.set(0.5);
    halo.blendMode = ADD;
    bodyLayer.addChild(halo);
  }

  // disco de galaxia
  let nebula = null;
  if (nebulaTex) {
    nebula = new PIXI.Sprite(nebulaTex);
    nebula.anchor.set(0.5);
    nebula.alpha = 0.55;
    bodyLayer.addChild(nebula);
  }

  // estrellitas orbitando
  const sparkles = [];
  for (let i = 0; i < cfg.sparkleCount; i++) {
    const sprite = new PIXI.Sprite(starTex);
    sprite.anchor.set(0.5);
    sprite.blendMode = ADD;
    bodyLayer.addChild(sprite);
    sparkles.push({
      sprite,
      angle: Math.random() * TAU,
      orbit: 0.15 + Math.random() * 1.45,          // en radios de pelota
      speed: (0.3 + Math.random() * 1.1) * (Math.random() < 0.5 ? -1 : 1) / (0.6 + Math.random()),
      size: 0.28 + Math.random() * 0.5,            // en radios de pelota
      phase: Math.random() * TAU,
      twinkle: 2 + Math.random() * 4,
      colorIdx: Math.random() * cfg.palette.length,
    });
  }

  // estela (pool)
  const TRAIL_MAX = cfg.trail ? 48 : 0;
  const trail = [];
  for (let i = 0; i < TRAIL_MAX; i++) {
    const sprite = new PIXI.Sprite(glowTex);
    sprite.anchor.set(0.5);
    sprite.blendMode = ADD;
    sprite.visible = false;
    trailLayer.addChild(sprite);
    trail.push({ sprite, life: 0, maxLife: 0.5, x: 0, y: 0, vx: 0, vy: 0, size: 1, color: 0xffffff });
  }
  let trailCursor = 0;
  let trailAcc = 0;

  let time = 0;

  function spawnTrail(x, y, vx, vy, radius) {
    const p = trail[trailCursor];
    trailCursor = (trailCursor + 1) % trail.length;
    p.life = p.maxLife = 0.35 + Math.random() * 0.35;
    p.x = x + (Math.random() - 0.5) * radius * 0.8;
    p.y = y + (Math.random() - 0.5) * radius * 0.8;
    p.vx = -vx * 0.15 + (Math.random() - 0.5) * 0.4;
    p.vy = -vy * 0.15 + (Math.random() - 0.5) * 0.4;
    p.size = (0.35 + Math.random() * 0.5) * radius / 64 * 2;
    p.color = paletteAt(cfg.palette, time * 0.8 + Math.random() * 2);
    p.sprite.visible = true;
  }

  /**
   * @param {number} dt      segundos desde el frame anterior
   * @param {number} x       posición X de la pelota (mundo)
   * @param {number} y       posición Y de la pelota (mundo)
   * @param {number} radius  radio de la pelota (mundo)
   * @param {number} [vx]    velocidad X (opcional, para la estela)
   * @param {number} [vy]    velocidad Y (opcional, para la estela)
   */
  function update(dt, x, y, radius, vx = 0, vy = 0) {
    dt = Math.min(dt, 0.1);
    time += dt;
    const k = cfg.intensity;

    container.position.set(x, y);
    trailLayer.position.set(-x, -y); // estela en coordenadas de mundo

    // halo con color cambiante y pulso suave
    if (halo) {
      const pulse = 1 + Math.sin(time * 2.4) * 0.08;
      halo.width = halo.height = radius * 2 * 2.6 * pulse;
      halo.tint = paletteAt(cfg.palette, time * 0.5);
      halo.alpha = Math.min(1, 0.55 * k);
    }

    // disco que rota lento
    if (nebula) {
      nebula.width = nebula.height = radius * 2 * 0.98;
      nebula.rotation += dt * 0.6;
    }

    // estrellitas
    for (const s of sparkles) {
      s.angle += s.speed * dt;
      const tw = 0.5 + 0.5 * Math.sin(time * s.twinkle + s.phase);
      const d = s.orbit * radius;
      s.sprite.position.set(Math.cos(s.angle) * d, Math.sin(s.angle) * d);
      const sz = s.size * radius * (0.6 + tw * 0.7);
      s.sprite.width = s.sprite.height = sz * 2;
      s.sprite.rotation = s.angle + time * 0.5;
      s.sprite.alpha = Math.min(1, (0.15 + tw * 0.85) * k);
      s.sprite.tint = paletteAt(cfg.palette, s.colorIdx + time * 0.3);
    }

    // estela
    if (trail.length) {
      const speed = Math.hypot(vx, vy);
      if (speed > cfg.trailMinSpeed) {
        trailAcc += dt * Math.min(80, 20 + speed * 6);
        while (trailAcc >= 1) {
          trailAcc -= 1;
          spawnTrail(x, y, vx, vy, radius);
        }
      }
      for (const p of trail) {
        if (p.life <= 0) continue;
        p.life -= dt;
        if (p.life <= 0) {
          p.sprite.visible = false;
          continue;
        }
        p.x += p.vx * dt * 60;
        p.y += p.vy * dt * 60;
        const t = p.life / p.maxLife;
        p.sprite.position.set(p.x, p.y);
        p.sprite.width = p.sprite.height = radius * 2 * p.size * (0.4 + t * 0.6);
        p.sprite.alpha = Math.min(1, t * 0.7 * k);
        p.sprite.tint = p.color;
      }
    }
  }

  function setVisible(v) {
    container.visible = !!v;
  }

  function destroy() {
    container.destroy({ children: true });
    glowTex.destroy(true);
    starTex.destroy(true);
    if (nebulaTex) nebulaTex.destroy(true);
  }

  return { container, update, setVisible, destroy, config: cfg };
}
