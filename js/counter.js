// Rundenzähler
import { $, fmt, francs, clock, show, store, api, poll, connectError, keepAwake, registerServiceWorker, codeFromLink, codeTyped, CFG_KEY } from './common.js';
import * as queue from './queue.js';
import { createMosaic } from './mosaic.js';
import { initNav } from './nav.js';
import { runClown, confetti, showTotal } from './party.js';

const PLACE = 'Finnenbahn';  // der Lauf findet nur an diesem einen Ort statt
const LOCK_MS = 2000;        // so lange steht die Bestätigung, dann ist der Zähler wieder frei
const POLL_MS = 15000;
const COUNTDOWN_S = 2;       // Sekunden bis zum Foto
const REVIEW_S = 6;          // danach wird das Foto automatisch gespeichert
const MAX_RETAKES = 3;       // damit niemand den Zähler blockiert
const CLASS_AUTO_S = 45;     // nach einem Neustart: ohne Eingabe gilt wieder die letzte Klasse
const STATE_KEY = 'sl.stand', STATION_KEY = 'sl.geraet', CLASS_KEY = 'sl.klassen', FACING_KEY = 'sl.kamera';

let cfg = store.get(CFG_KEY);
let server = store.get(STATE_KEY) || { goal: 1000, chf: 0, cause: '', total: 0, station_total: 0, photos: 0, classes: [] };
// Bleibt auch nach dem Abmelden gleich, damit wartende Runden beim richtigen Gerät landen.
let stationId = store.get(STATION_KEY);
if (!stationId) { stationId = crypto.randomUUID(); store.set(STATION_KEY, stationId); }

let waiting = [];            // noch nicht bestätigte Runden dieses Anlasses
let online = false, lastSync = null, locked = false, klasse = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ====== Server ======
function applyState(s) {
  server = s;
  store.set(STATE_KEY, s);
  lastSync = new Date();
  online = true;
  alertText('code', '');
}
async function loadWaiting() {
  const all = (await queue.all()).filter((x) => x.eventId === server.eventId);
  // Nach «Alles auf 0 setzen» fallen auch vorher gezählte, noch nicht gesendete Runden weg
  const old = all.filter((x) => server.resetAt && x.resetAt !== server.resetAt && Date.parse(x.createdAt) < Date.parse(server.resetAt));
  for (const x of old) await queue.remove(x.id);
  waiting = all.filter((x) => !old.includes(x));
}

let syncing = false, again = false, retryTimer = 0, backoff = 3000;
async function sync({ stuckToo = false } = {}) {
  if (!cfg) return;
  if (syncing) { again = true; return; }
  syncing = true;
  try {
    do {
      again = false;
      await loadWaiting();
      const todo = waiting.filter((x) => stuckToo || !x.stuck);
      for (const item of todo) await sendLap(item);
      stuckToo = false;
      if (!todo.length || server.klasse !== klasse) await loadState();
    } while (again);
    backoff = 3000;
  } catch (e) {
    online = false;
    if (e.status === 401) alertText('code', 'Der Anlass-Code wurde geändert. Runden werden weiter auf diesem Gerät gespeichert.');
    clearTimeout(retryTimer);
    retryTimer = setTimeout(sync, backoff);
    backoff = Math.min(backoff * 2, 60000);
  } finally {
    syncing = false;
    await loadWaiting();
    render();
  }
}
async function sendLap(item) {
  const { stuck, eventId, ...lap } = item;
  try {
    const j = await api({ action: 'lap', secret: cfg.secret, ...lap });
    await queue.remove(item.id);
    waiting = waiting.filter((x) => x.id !== item.id);
    applyState({ ...j.state, ...(item.klasse === klasse ? {} : { klasse: server.klasse, klasse_total: server.klasse_total }) });
    render();
  } catch (e) {
    if (item.image && (e.code === 'bad_photo' || e.status === 413)) {   // Foto unbrauchbar: Runde ohne Bild senden
      const slim = { ...item, image: null, thumb: null };
      await queue.add(slim);
      return sendLap(slim);
    }
    // Vom Server abgelehnte Runden nie wegwerfen: aufbewahren und im Admin-Menü anzeigen
    if (e.status === 400) return queue.add({ ...item, stuck: true });
    throw e;
  }
}
async function loadState() {
  const asked = klasse;
  const j = await api({ action: 'state', secret: cfg.secret, stationId, station: PLACE, klasse: asked });
  applyState(j.state);
}

// ====== Anzeige ======
const alerts = new Map();
function alertText(key, text) {
  if (text) alerts.set(key, text); else alerts.delete(key);
  $('alert').textContent = [...alerts.values()].join(' ');
  show('alert', alerts.size > 0);
  show('newCode', alerts.has('code'));
}
function render() {
  const pending = waiting.length, total = server.total + pending, goal = server.goal || 1;
  const pct = Math.min(100, Math.floor(total / goal * 100));
  showTotal(total);
  $('goalText').textContent = `Ziel: ${fmt(goal)} Runden`;
  $('pctText').textContent = pct + ' %';
  $('barfill').style.width = pct + '%';
  $('amount').textContent = francs(total, server.chf);
  $('chfText').textContent = `♥ gesammelt ${server.cause}`;
  show('grpBox', !!klasse);
  if (klasse) {
    const known = server.klasse === klasse;
    const n = server.klasse_total + waiting.filter((x) => x.klasse === klasse).length;
    $('grpName').textContent = 'Es läuft: ' + klasse;
    $('grpCount').textContent = known ? fmt(n) : '…';
  }
  $('subline').textContent = [server.name, PLACE].filter(Boolean).join(' · ');
  $('whoText').textContent = klasse ? 'Es läuft: ' + klasse : 'Wer läuft?';
  $('netChip').classList.toggle('off', !online);
  $('netText').textContent = online ? (pending ? `Online · ${pending} senden …` : 'Online') : (pending ? `Offline · ${pending} warten` : 'Offline');
  $('aNet').textContent = online ? 'online' : 'offline';
  $('aPending').textContent = String(pending);
  $('aStuck').textContent = String(waiting.filter((x) => x.stuck).length);
  $('aSync').textContent = lastSync ? lastSync.toLocaleTimeString('de-CH') : '–';
  $('aCam').textContent = stream ? 'läuft' : (camFailed ? 'Fehler – Kamera-Erlaubnis prüfen' : 'aus (startet bei «Mit Foto»)');
  $('aPhotos').textContent = fmt(server.photos);
}
// Genau einen Inhalt im Fotorahmen zeigen
function frame(label, ...ids) {
  $('photoLabel').textContent = label;
  $('frame').classList.toggle('nophoto', ids.includes('frameMsg'));
  $('frame').classList.toggle('pic', ids.includes('video') || ids.includes('shot'));
  $('frame').classList.toggle('idle', ids.includes('mini'));
  $('frame').classList.toggle('mirror', facing === 'user');
  // Auf dem Handy wird das Bild gross, solange fotografiert oder das Foto geprüft wird (design.css)
  document.body.classList.toggle('shoot', ids.includes('video') || (ids.includes('shot') && !ids.includes('frameTag')));
  ['mini', 'miniEmpty', 'video', 'shot', 'frameMsg', 'frameTag', 'retakeOverlay', 'countdown', 'flipBtn'].forEach((x) => show(x, ids.includes(x)));
}
function showIdle() {
  frame('Wer schon gelaufen ist', miniCount ? 'mini' : 'miniEmpty');
  if (miniCount) mini.layout();
}
function showOnly(id) { ['buttons', 'prompt', 'review', 'confirm'].forEach((x) => show(x, x === id)); }
function setShot(blob) {
  if ($('shot').src.startsWith('blob:')) URL.revokeObjectURL($('shot').src);
  $('shot').src = URL.createObjectURL(blob);
}

// Kleines Mosaik im Ruhezustand; absichtlich nicht antippbar, damit der Zähler frei bleibt
const mini = createMosaic($('mini'), { cols: 42, overlayAlpha: 0.45 });
let miniCount = 0;
const loadMini = poll(async () => {
  if (!cfg) return;
  try {
    const { photos } = await api({ action: 'gallery', secret: cfg.secret, limit: 80 });
    miniCount = photos.length;
    mini.setPhotos(photos);
    if (!locked) showIdle();
  } catch { /* nächster Versuch in 30 s */ }
}, 30000);

// ====== Kamera (läuft nur während «Mit Foto») ======
let stream = null, camFailed = false;
let facing = store.get(FACING_KEY) || 'user';   // 'user' = Kamera vorne, 'environment' = Kamera hinten
async function startCamera() {
  if (stream?.active) return true;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
    $('video').srcObject = stream;
    await $('video').play().catch(() => {});
    camFailed = false;
  } catch { stream = null; camFailed = true; }
  render();
  return !!stream;
}
function stopCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  $('video').srcObject = null;
  render();
}
function snapshot(source, w, h, max) {
  const scale = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale); c.height = Math.round(h * scale);
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return c;
}
async function capture() {
  const v = $('video');
  if (!stream || !v.videoWidth) return null;
  const big = snapshot(v, v.videoWidth, v.videoHeight, 1280), small = snapshot(big, big.width, big.height, 480);
  const blob = await new Promise((r) => big.toBlob(r, 'image/jpeg', 0.75));
  return blob && { blob, image: big.toDataURL('image/jpeg', 0.75), thumb: small.toDataURL('image/jpeg', 0.7) };
}

let audio = null;
function beep(freq) {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.25, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(t + 0.26);
  } catch { /* ohne Ton */ }
}

// ====== Runde zählen ======
let shot = null, reviewTimer = 0, retakes = 0, attempt = 0;
function press(withPhoto) {
  if (locked || !cfg || overlayOpen()) return;
  locked = true;
  keepAwake();
  beep(880);
  if (withPhoto) { retakes = 0; takePhoto(); } else commitLap(null, 'Ohne Foto gezählt');
}
// Countdown → Foto → Vorschau mit «Wiederholen» / «Passt so»
async function takePhoto() {
  const mine = ++attempt;      // «Kamera drehen» startet einen neuen Versuch, der alte hört dann auf
  shot = null;
  clearInterval(reviewTimer);
  showOnly('prompt');
  const failed = () => { stopCamera(); commitLap(null, 'Kamera nicht bereit – ohne Foto gezählt'); };
  if (!await startCamera()) return failed();
  frame('Kamera', 'video', 'countdown', 'flipBtn');
  for (let n = COUNTDOWN_S; n > 0; n--) {
    $('countdown').replaceChildren(Object.assign(document.createElement('span'), { textContent: n }));
    beep(660);
    await sleep(1000);
    if (mine !== attempt) return;
  }
  const fl = $('flash'); fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go');
  beep(1320);
  shot = await capture().catch(() => null);
  if (!shot) return failed();
  review();
}
function flipCamera() {
  if (!stream || shot) return;
  facing = facing === 'user' ? 'environment' : 'user';
  store.set(FACING_KEY, facing);
  attempt += 1;
  stopCamera();
  takePhoto();
}
function review() {
  const canRetake = retakes < MAX_RETAKES;
  setShot(shot.blob);
  frame('Dein Foto', 'shot', ...(canRetake ? ['retakeOverlay'] : []));
  $('btnRetake').disabled = !canRetake;
  $('btnRetake').style.opacity = canRetake ? '1' : '.45';
  $('retakeSub').textContent = canRetake ? 'Neues Foto machen' : 'Keine weiteren Versuche';
  showOnly('review');
  let left = REVIEW_S;
  const tick = () => { $('acceptSub').textContent = `Wird in ${left} s gespeichert`; if (left-- <= 0) accept(); };
  tick();
  reviewTimer = setInterval(tick, 1000);
}
function retake() {
  if (!shot || retakes >= MAX_RETAKES) return;
  retakes += 1;
  takePhoto();
}
function accept() {
  if (!shot) return;
  clearInterval(reviewTimer);
  const s = shot;
  shot = null;
  beep(990);
  stopCamera();
  commitLap(s, 'Foto gespeichert');
}
async function commitLap(photo, message) {
  const now = new Date();
  const item = { id: crypto.randomUUID(), eventId: server.eventId, resetAt: server.resetAt || null, createdAt: now.toISOString(), klasse,
    stationId, station: PLACE, image: photo?.image || null, thumb: photo?.thumb || null };
  const saved = await queue.add(item);
  alertText('memory', saved === 'memory' ? 'Dieses iPad kann nichts speichern. Bitte die App nicht schliessen, bis «Online» steht, und das Organisationsteam holen.' : '');
  if (saved === 'no_photo') message = 'Speicher voll – ohne Foto gezählt';
  waiting.push(item);
  render();
  $('frameTag').textContent = [`Runde ${$('total').textContent}`, klasse, clock(now)].filter(Boolean).join(' · ');
  $('frameMsg').textContent = 'Ohne Foto gezählt – kein Bild gespeichert';
  frame('Letzte Runde', photo ? 'shot' : 'frameMsg', 'frameTag');
  $('confirmSub').textContent = message + (klasse ? ' · ' + klasse : '');
  showOnly('confirm');
  runClown();
  confetti();
  sync().then(() => { if (photo) loadMini(); });
  setTimeout(() => { locked = false; showOnly('buttons'); showIdle(); }, LOCK_MS);
}
$('btnNo').addEventListener('click', () => press(false));
$('btnYes').addEventListener('click', () => press(true));
$('btnRetake').addEventListener('click', retake);
$('retakeOverlay').addEventListener('click', retake);
$('btnAccept').addEventListener('click', accept);
$('flipBtn').addEventListener('click', flipCamera);

// Optional: Bluetooth-Taster, der sich als Tastatur meldet (Enter/1 = ohne Foto, Leertaste/2 = mit Foto)
const overlayOpen = () => !!document.querySelector(':is(.overlay, .overlay-any):not(.hidden)');
document.addEventListener('keydown', (e) => {
  if (!cfg || overlayOpen()) return;
  const first = e.key === 'Enter' || e.key === '1', second = e.key === ' ' || e.key === '2';
  if (!first && !second) return;
  e.preventDefault();
  if (e.repeat) return;
  if (shot) { if (first) accept(); else retake(); } else press(second);
});

// ====== Wer läuft? ======
let klassTimer = 0;
const recent = () => store.get(CLASS_KEY) || [];
const CLASS_HINT = $('koSub').textContent;
function askClass(auto) {
  const last = recent()[0];
  $('koSugg').replaceChildren(...[...new Set([...server.classes, ...recent()])].slice(0, 16).map((k) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: k, className: k === last ? 'last' : '' });
    b.addEventListener('click', () => setClass(k));
    return b;
  }));
  $('koInput').value = klasse || '';
  $('koSub').textContent = CLASS_HINT;
  clearInterval(klassTimer);
  if (auto && last) {
    let left = CLASS_AUTO_S;
    const tick = () => { $('koSub').textContent = `Ohne Eingabe gilt in ${left} s wieder «${last}».`; if (left-- <= 0) setClass(last); };
    tick();
    klassTimer = setInterval(tick, 1000);
  }
  show('klassBox', true);
}
function setClass(k) {
  clearInterval(klassTimer);
  klasse = k.trim().slice(0, 30) || null;
  if (klasse) store.set(CLASS_KEY, [klasse, ...recent().filter((x) => x !== klasse)].slice(0, 8));
  show('klassBox', false);
  $('koInput').blur();
  render();
  sync();
}
$('koInput').addEventListener('input', () => clearInterval(klassTimer));
$('koForm').addEventListener('submit', (e) => { e.preventDefault(); setClass($('koInput').value); });
$('koNone').addEventListener('click', () => setClass(''));
$('whoBtn').addEventListener('click', () => { if (!locked) askClass(false); });

// ====== Einrichtung ======
// Der Anlass-Code wurde geändert: nur den Code neu eingeben, PIN und wartende Runden bleiben
$('newCode').addEventListener('click', () => {
  if (locked) return;
  show('sPinRow', false); $('sPin').required = false; $('sCode').value = '';
  show('app', false); show('setup', true); $('sCode').focus();
});
$('setupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const secret = $('sCode').value.trim().toUpperCase(), pin = cfg?.pin || $('sPin').value.trim();
  $('setupBtn').disabled = true;
  $('setupBtn').textContent = 'Prüfe Code …';
  show('setupErr', false);
  try {
    applyState((await api({ action: 'state', secret, stationId, station: PLACE })).state);
    cfg = { secret, pin };
    store.set(CFG_KEY, cfg);
    start();
  } catch (ex) {
    $('setupErr').textContent = connectError(ex);
    show('setupErr', true);
  } finally {
    $('setupBtn').disabled = false;
    $('setupBtn').textContent = 'Verbinden und starten';
  }
});

// ====== Admin: Zahnrad 2 Sekunden halten, dann PIN ======
let holdTimer = 0, pin = '';
$('gear').addEventListener('pointerdown', () => { holdTimer = setTimeout(() => { pin = ''; $('pinDots').textContent = ' '; show('pinBox', true); }, 2000); });
['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => $('gear').addEventListener(ev, () => clearTimeout(holdTimer)));
['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].forEach((k) => {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: k });
  b.addEventListener('click', () => {
    if (k === 'OK') {
      if (pin === cfg.pin) { show('pinBox', false); openAdmin(); } else { pin = ''; $('pinDots').textContent = 'Falsch'; }
      return;
    }
    pin = k === '⌫' ? pin.slice(0, -1) : (pin + k).slice(0, 6);
    $('pinDots').textContent = '•'.repeat(pin.length) || ' ';
  });
  $('keypad').appendChild(b);
});
$('pinCancel').addEventListener('click', () => show('pinBox', false));

let logoutArmed = false;
function warn(text) { $('aWarn').textContent = text; show('aWarn', !!text); }
function openAdmin() {
  logoutArmed = false;
  $('aLogout').textContent = 'Gerät abmelden';
  warn('');
  render();
  show('admin', true);
}
const nav = initNav({ button: false, onChange: () => { sync(); loadMini(); } });
$('menuBtn').addEventListener('click', () => { if (!locked) nav.open(); });
$('aClose').addEventListener('click', () => show('admin', false));
$('aSyncNow').addEventListener('click', () => { backoff = 3000; sync({ stuckToo: true }); });
$('aKlasse').addEventListener('click', () => { show('admin', false); askClass(false); });
$('aScreens').addEventListener('click', () => { show('admin', false); nav.open(); });
$('aCamRestart').addEventListener('click', async () => {
  show('admin', false);
  locked = true;
  if (await startCamera()) { frame('Kamera', 'video'); await sleep(3000); }
  stopCamera();
  locked = false;
  showIdle();
  show('admin', true);
});
$('aLogout').addEventListener('click', () => {
  if (!logoutArmed) {
    logoutArmed = true;
    $('aLogout').textContent = 'Wirklich abmelden? Nochmals tippen';
    if (waiting.length) warn(`Achtung: ${waiting.length} Runden sind noch nicht hochgeladen. Sie bleiben auf dem iPad und werden gesendet, sobald es wieder für denselben Anlass eingerichtet ist.`);
    return;
  }
  store.del(CFG_KEY);
  store.del(STATE_KEY);
  location.reload();
});

// ====== Start ======
async function start() {
  show('setup', false); show('app', true);
  navigator.storage?.persist?.().catch(() => {});   // Browser bitten, wartende Runden nicht aufzuräumen
  await loadWaiting();
  render(); showIdle(); askClass(true);
  keepAwake(); loadMini(); sync();
}
setInterval(() => { if (!syncing) sync(); }, POLL_MS);
addEventListener('online', () => { backoff = 3000; sync(); });
addEventListener('offline', () => { online = false; render(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && cfg) { keepAwake(); loadMini(); sync(); } });
document.addEventListener('gesturestart', (e) => e.preventDefault());
codeFromLink();
if (cfg && codeTyped()) { cfg.secret = $('sCode').value; store.set(CFG_KEY, cfg); }   // neuer QR-Code auf eingerichtetem Gerät
registerServiceWorker(() => locked || (!$('setup').classList.contains('hidden') && codeTyped()));
if (cfg) start(); else { show('setup', true); if (codeTyped()) $('sPin').focus(); }
