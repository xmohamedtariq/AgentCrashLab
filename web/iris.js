// Sample an annular field once. A slow CSS rotation keeps scrolling light.
export function iris(canvas) {
  const c = canvas.getContext("2d");
  if (!c) return;
  const side = 1180;
  canvas.width = canvas.height = side;
  c.scale(side / 600, side / 600);
  c.translate(300, 300);
  const tau = 2 * Math.PI;
  let seed = 302;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  const glow = c.createRadialGradient(0, 0, 45, 0, 0, 296);
  for (const [pos, color] of [
    [0, "#03081900"],
    [0.19, "#0b39bb39"],
    [0.33, "#1866e885"],
    [0.47, "#243cf441"],
    [1, "#0c1e9e00"],
  ])
    glow.addColorStop(pos, color);
  c.fillStyle = glow;
  c.fillRect(-300, -300, 600, 600);
  c.globalCompositeOperation = "lighter";
  function point(a, i) {
    const k = i / 140,
      r =
        136 +
        42 * k +
        Math.sin(a * 3 + k * 5) * 18 +
        Math.cos(2 * a - k * 4.2) * 15 +
        Math.sin(a * 5 + k * 6) * 5;
    return [r * Math.cos(a), r * Math.sin(a) * 0.95];
  }
  for (let i = 0; i < 141; i++) {
    let v = i / 140;
    c.beginPath();
    for (let j = 0; j <= 560; j++) {
      let a = (j * tau) / 560;
      let [x, y] = point(a, i);
      c.lineTo(x, y);
    }
    c.lineWidth = i % 9 === 0 ? 1.05 : 0.48;
    c.strokeStyle =
      "hsla(" +
      (188 + v * 55) +
      ",100%,55%," +
      (i % 9 === 0 ? 0.3 : 0.14) +
      ")";
    c.stroke();
  }
  for (let i = 0; i < 16800; i++) {
    const a = random() * tau,
      depth = random(),
      [x, y] = point(a, depth * 140),
      drift = (random() - 0.5) * Math.pow(random(), 3) * 153,
      size = random() ** 4 * 1.57 + 0.25;
    c.fillStyle =
      "hsla(" +
      (185 + depth * 66) +
      ",100%,65%," +
      (0.2 + 0.72 * random()) +
      ")";
    c.fillRect(x + drift * Math.cos(a), y + drift * Math.sin(a), size, size);
  }
  for (let i = 0; i < 520; i++) {
    const a = random() * tau,
      r = 145 + random() * 104;
    c.strokeStyle = "rgba(89,142,255," + random() * 0.26 + ")";
    c.beginPath();
    c.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    const l = r + random() ** 4 * 50;
    c.lineTo(Math.cos(a) * l, Math.sin(a) * l);
    c.stroke();
  }
}
