// Couched : fonds animés du lanceur, dessinés sur un seul canvas.
// L'animation s'arrête dès que le lanceur n'est plus au premier plan (vidéo en cours).
(() => {
  const canvas = document.getElementById("fx");
  const ctx = canvas.getContext("2d");
  const rnd = (a, b) => a + Math.random() * (b - a);
  let kind = "none", speed = 1, accent = "#ffffff", items = [], frame = 0, last = 0, time = 0, W = 0, H = 0;

  const COUNT = { aurora: 5, stars: 160, bubbles: 26, snow: 130 };
  const AURORA = ["#3d5afe", "#8e24aa", "#00acc1", "#1e88e5"];

  function reset() {
    // L'aurore est floue par nature : une petite image agrandie suffit et coûte très peu.
    const k = kind === "aurora" ? 0.1 : 1;
    W = canvas.width = Math.max(1, Math.round(innerWidth * k));
    H = canvas.height = Math.max(1, Math.round(innerHeight * k));
    items = Array.from({ length: COUNT[kind] || 0 }, (_, i) => ({
      i, x: rnd(0, W), y: rnd(0, H), r: rnd(0, 1), v: rnd(0.4, 1), p: rnd(0, Math.PI * 2),
    }));
  }

  function dot(x, y, r, color, alpha) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const DRAW = {
    aurora(o) {
      const x = W * (0.5 + 0.5 * Math.sin(time * 0.11 * o.v + o.p)), y = H * (0.5 + 0.5 * Math.cos(time * 0.09 * o.v + o.p * 2));
      const r = W * (0.3 + o.r * 0.2), g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const c = o.i === 0 ? accent : AURORA[o.i - 1];
      g.addColorStop(0, c);
      g.addColorStop(1, c + "00");
      ctx.globalAlpha = o.i === 0 ? 0.25 : 0.4;
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    },
    stars(o, dt) {
      o.x = (o.x - dt * 6 * o.v + W) % W;
      dot(o.x, o.y, 0.6 + o.r * 1.6, "#fff", 0.25 + 0.6 * Math.abs(Math.sin(time * o.v + o.p)));
    },
    bubbles(o, dt) {
      const r = 20 + o.r * 70;
      o.y -= dt * 22 * o.v;
      if (o.y < -r) { o.y = H + r; o.x = rnd(0, W); }
      dot(o.x + Math.sin(time * 0.5 + o.p) * 30, o.y, r, o.i % 3 ? "#fff" : accent, 0.05 + o.r * 0.06);
    },
    snow(o, dt) {
      o.y += dt * 45 * o.v;
      if (o.y > H + 5) { o.y = -5; o.x = rnd(0, W); }
      dot(o.x + Math.sin(time * o.v + o.p) * 18, o.y, 1.2 + o.r * 2.6, "#fff", 0.35 + o.r * 0.45);
    },
  };

  function draw(now) {
    const dt = Math.max(0, Math.min(0.1, (now - last) / 1000)) * speed;
    last = now;
    time += dt;
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, W, H);
    for (const o of items) DRAW[kind](o, dt);
    frame = requestAnimationFrame(draw);
  }
  function update() {
    const run = !!DRAW[kind] && document.hasFocus() && !document.hidden;
    if (run && !frame) { last = performance.now(); frame = requestAnimationFrame(draw); }
    if (!run && frame) { cancelAnimationFrame(frame); frame = 0; }
  }

  for (const e of ["focus", "blur"]) addEventListener(e, () => setTimeout(update, 0));
  document.addEventListener("visibilitychange", update);
  addEventListener("resize", reset);

  window.__couchedFx = {
    get running() { return !!frame; },
    set(k, s, color) {
      speed = s;
      accent = color;
      if (k !== kind) { kind = k; reset(); ctx.clearRect(0, 0, W, H); }
      canvas.hidden = !DRAW[kind];
      update();
    },
  };
})();
