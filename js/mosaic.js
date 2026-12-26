// Foto-Mosaik: viele kleine Fotos, darüber halb durchsichtig das Motivbild. Dazu die grosse Fotoansicht.
import { clock } from './common.js';

const TILE = 96;       // Kantenlänge der gespeicherten Mini-Fotos in Pixeln (hält den Speicherbedarf klein)
const TINT = 0.12;     // wie stark jedes Foto eingefärbt wird (0 = gar nicht, 1 = nur Farbe)
const OVERLAY = 0.5;   // wie deutlich das scharfe Motiv über den Fotos liegt
const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function newCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

export function createMosaic(canvas, { cols, onOpen = null }) {
  const ctx = canvas.getContext('2d');
  const photos = new Map();          // id -> { p, tile, lum }
  let motif = null, overlay = null, cells = [], cellPhoto = [], rows = 1, cw = 1, ch = 1, raf = 0, timer = 0;

  const m = new Image();
  m.onload = () => { motif = m; layout(); };
  m.src = 'img/mosaik-motiv.png';

  // Ganzes Motiv einpassen; der Rand wird mit den Randfarben des Bildes aufgefüllt
  function drawMotif(c, cw, ch) {
    c.imageSmoothingQuality = 'high';
    const mw = motif.width, mh = motif.height, scale = Math.min(cw / mw, ch / mh);
    const w = mw * scale, h = mh * scale, x = (cw - w) / 2, y = (ch - h) / 2;
    if (x > 0) { c.drawImage(motif, 0, 0, 1, mh, 0, 0, cw / 2, ch); c.drawImage(motif, mw - 1, 0, 1, mh, cw / 2, 0, cw / 2, ch); }
    if (y > 0) { c.drawImage(motif, 0, 0, mw, 1, 0, 0, cw, ch / 2); c.drawImage(motif, 0, mh - 1, mw, 1, 0, ch / 2, cw, ch / 2); }
    c.drawImage(motif, x, y, w, h);
  }

  function layout() {
    const rect = canvas.getBoundingClientRect();
    if (!motif || !rect.width || !rect.height) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    rows = Math.max(8, Math.round(cols * rect.height / rect.width));
    cw = canvas.width / cols; ch = canvas.height / rows;
    const tc = newCanvas(cols, rows).getContext('2d', { willReadFrequently: true });
    drawMotif(tc, cols, rows);
    const d = tc.getImageData(0, 0, cols, rows).data;
    cells = Array.from({ length: cols * rows }, (_, i) => {
      const [r, g, b] = d.subarray(i * 4, i * 4 + 3);
      return { r, g, b, lum: luminance(r, g, b) };
    });
    overlay = newCanvas(canvas.width, canvas.height);
    drawMotif(overlay.getContext('2d'), overlay.width, overlay.height);
    redraw();
  }

  // Jeder Zelle ein Foto mit passender Helligkeit zuordnen, Nachbarn möglichst verschieden
  function assign() {
    const byLum = [...photos.values()].filter((x) => x.tile).sort((a, b) => a.lum - b.lum);
    cellPhoto = new Array(cells.length).fill(null);
    if (!byLum.length) return;
    const k = Math.min(5, byLum.length);
    cells.forEach((cell, i) => {
      let lo = 0, hi = byLum.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (byLum[mid].lum < cell.lum) lo = mid + 1; else hi = mid; }
      const start = Math.max(0, Math.min(byLum.length - k, lo - (k >> 1)));
      const seed = Math.imul(i, 2654435761) >>> 0;
      const near = Array.from({ length: k }, (_, t) => byLum[start + ((seed + t) % k)]);
      const left = i % cols ? cellPhoto[i - 1] : null, up = cellPhoto[i - cols] || null;
      cellPhoto[i] = near.find((c) => c !== left && c !== up) || near[0];
    });
  }

  function redraw() {
    assign();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      cells.forEach((c, i) => {
        const col = i % cols, row = Math.floor(i / cols);
        const x = Math.floor(col * cw), y = Math.floor(row * ch);
        const w = Math.ceil((col + 1) * cw) - x, h = Math.ceil((row + 1) * ch) - y;
        const ph = cellPhoto[i];
        if (ph) ctx.drawImage(ph.tile, x, y, w, h);
        ctx.fillStyle = `rgba(${c.r},${c.g},${c.b},${ph ? TINT : 1})`;
        ctx.fillRect(x, y, w, h);
      });
      if (!overlay) return;
      ctx.globalAlpha = OVERLAY;
      ctx.drawImage(overlay, 0, 0);
      ctx.globalAlpha = 1;
    });
  }
  const redrawSoon = () => { clearTimeout(timer); timer = setTimeout(redraw, 250); };

  function load(p) {
    const rec = { p, tile: null, lum: 0 };
    photos.set(p.id, rec);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const s = Math.min(img.naturalWidth, img.naturalHeight), tile = newCanvas(TILE, TILE), c = tile.getContext('2d');
      c.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, TILE, TILE);
      const one = newCanvas(8, 8).getContext('2d', { willReadFrequently: true });
      one.drawImage(tile, 0, 0, 8, 8);
      const d = one.getImageData(0, 0, 8, 8).data;
      let sum = 0;
      for (let j = 0; j < d.length; j += 4) sum += luminance(d[j], d[j + 1], d[j + 2]);
      rec.lum = sum / 64; rec.tile = tile;
      redrawSoon();
    };
    img.onerror = () => { if (photos.get(p.id) === rec) photos.delete(p.id); };   // nächste Abfrage versucht es nochmals
    img.src = p.thumb;
  }

  function setPhotos(list) {
    const keep = new Set(list.map((p) => p.id));
    let gone = false;
    for (const id of photos.keys()) if (!keep.has(id)) { photos.delete(id); gone = true; }
    for (const p of list) { const rec = photos.get(p.id); if (rec) rec.p = p; else load(p); }
    if (gone) redrawSoon();
  }

  const photoAt = (ev) => {
    const r = canvas.getBoundingClientRect();
    const x = Math.floor((ev.clientX - r.left) / r.width * cols), y = Math.floor((ev.clientY - r.top) / r.height * rows);
    return x >= 0 && y >= 0 && x < cols && y < rows ? cellPhoto[y * cols + x] : null;
  };
  if (onOpen) {
    canvas.addEventListener('click', (ev) => { const ph = photoAt(ev); if (ph) onOpen(ph.p); });
    canvas.addEventListener('mousemove', (ev) => { canvas.style.cursor = photoAt(ev) ? 'zoom-in' : 'default'; });
  }
  addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(layout, 200); });
  return { setPhotos, layout, loaded: () => [...photos.values()].filter((x) => x.tile).length };
}

export const photoCaption = (p) => [p.klasse, p.station, clock(p.at)].filter(Boolean).join(' · ');

// Grosse Ansicht mit Wischen und Pfeiltasten; schliesst sich nach 20 s von selbst
export function createLightbox() {
  const box = document.createElement('div');
  box.className = 'lb hidden';
  box.innerHTML = '<button class="lb-x" type="button" aria-label="Schliessen">×</button>' +
    '<button class="lb-nav lb-prev" type="button" aria-label="Vorheriges Foto">‹</button>' +
    '<figure><img alt="Foto einer Läuferin oder eines Läufers"><figcaption></figcaption></figure>' +
    '<button class="lb-nav lb-next" type="button" aria-label="Nächstes Foto">›</button>';
  document.body.appendChild(box);
  const q = (s) => box.querySelector(s);
  let list = [], idx = 0, timer = 0, startX = null;
  function go(i) {
    idx = (i + list.length) % list.length;
    q('img').src = list[idx].url;
    q('figcaption').textContent = `${photoCaption(list[idx])} · Foto ${idx + 1} von ${list.length}`;
    clearTimeout(timer); timer = setTimeout(close, 20000);
  }
  function open(p, all) {
    list = all.some((x) => x.id === p.id) ? all : [p];
    box.classList.remove('hidden');
    go(list.findIndex((x) => x.id === p.id));
  }
  function close() { clearTimeout(timer); box.classList.add('hidden'); }
  q('.lb-x').addEventListener('click', close);
  q('.lb-prev').addEventListener('click', () => go(idx - 1));
  q('.lb-next').addEventListener('click', () => go(idx + 1));
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  document.addEventListener('keydown', (e) => {
    if (box.classList.contains('hidden')) return;
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') go(idx - 1);
    if (e.key === 'ArrowRight') go(idx + 1);
  });
  box.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; }, { passive: true });
  box.addEventListener('touchend', (e) => {
    const dx = startX === null ? 0 : e.changedTouches[0].clientX - startX;
    if (Math.abs(dx) > 50) go(idx + (dx < 0 ? 1 : -1));
    startX = null;
  });
  return { open };
}
