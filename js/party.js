// Freude nach jeder Runde: Der Clown rennt einmal um den Ring, danach regnet es Konfetti.
import { $, fmt } from './common.js';

const RUN_MS = 900;            // wie .orbit.go in design.css
const PIECES = 170;
const COLORS = ['#D75E93', '#fff', '#FFD23F', '#1C4F82', '#8FD8F5'];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const rand = (a, b) => a + Math.random() * (b - a);

// Grosse Zahl im Ring; je länger sie ist, desto kleiner wird die Schrift
export function showTotal(total) {
  const text = fmt(total);
  $('total').textContent = text;
  $('total').dataset.len = Math.min(text.length, 7);
}

export function runClown() {
  const o = $('orbit');
  o.classList.remove('go'); void o.offsetWidth; o.classList.add('go');
}

let canvas = null, ctx = null, pieces = [], running = false, last = 0, timer = 0;
export function confetti() {
  if (calm.matches) return;
  clearTimeout(timer);
  timer = setTimeout(rain, RUN_MS * 0.7);
}
function rain() {
  if (!canvas) {
    canvas = Object.assign(document.createElement('canvas'), { className: 'confetti' });
    canvas.setAttribute('aria-hidden', 'true');
    document.body.append(canvas);
    ctx = canvas.getContext('2d');
  }
  const w = innerWidth, h = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = w * dpr; canvas.height = h * dpr;
  pieces = Array.from({ length: PIECES }, (_, i) => ({
    x: rand(0, w), y: rand(-h * 0.8, -30), speed: rand(h * 0.55, h * 0.95), sway: rand(10, 30), phase: rand(0, 6),
    angle: rand(0, 6), spin: rand(-4, 4), size: rand(9, 17), color: COLORS[i % COLORS.length] }));
  if (running) return;
  running = true;
  last = performance.now();
  requestAnimationFrame(tick);
}
function tick(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)), dpr = canvas.width / innerWidth;
  last = now;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  pieces = pieces.filter((p) => p.y < innerHeight + 30);
  for (const p of pieces) {
    p.y += p.speed * dt; p.angle += p.spin * dt; p.phase += 3 * dt;
    ctx.save();
    ctx.translate(p.x + Math.sin(p.phase) * p.sway, p.y);
    ctx.rotate(p.angle);
    ctx.scale(1, Math.cos(p.phase * 2.2));
    ctx.fillStyle = p.color;
    ctx.fillRect(-p.size / 2, -p.size * 0.35, p.size, p.size * 0.7);
    ctx.restore();
  }
  if (pieces.length) requestAnimationFrame(tick); else running = false;
}
