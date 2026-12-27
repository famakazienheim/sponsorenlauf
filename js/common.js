// Gemeinsame Helfer für alle drei Bildschirme.
import { FN_URL, API_KEY } from './config.js';

export const $ = (id) => document.getElementById(id);
export const fmt = (n) => Number(n || 0).toLocaleString('de-CH');
export const francs = (laps, chf) => 'CHF ' + fmt(Math.round((laps || 0) * Number(chf || 0)));
export const clock = (d) => new Date(d).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
export const show = (id, on) => $(id).classList.toggle('hidden', !on);

// localStorage kann gesperrt oder voll sein; die App läuft dann weiter.
export const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } },
  del(key) { try { localStorage.removeItem(key); } catch { /* egal */ } },
};
export const CFG_KEY = 'sl.posten';       // { secret, pin }
export const SCREEN_KEY = 'sl.anzeige';   // Anlass-Code für Wand und Mosaik
export const eventCode = () => store.get(SCREEN_KEY) || store.get(CFG_KEY)?.secret || null;

export async function api(payload) {
  if (!FN_URL) throw Object.assign(new Error('Server noch nicht eingerichtet'), { status: 0, code: 'no_server' });
  const r = await fetch(FN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: API_KEY },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(payload.image ? 45000 : 15000),   // sonst blockiert ein hängendes WLAN alles Weitere
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'HTTP ' + r.status), { status: r.status, code: j.code });
  return j;
}
export const connectError = (e) => (e.status === 401 ? 'Dieser Anlass-Code ist ungültig.'
  : e.code === 'no_server' ? 'Der Server ist noch nicht eingerichtet (js/config.js).'
  : 'Keine Verbindung zum Server. Bitte Internet prüfen und nochmals versuchen.');

let wakeLock = null;
export async function keepAwake() {
  try {
    if (!('wakeLock' in navigator) || wakeLock) return;
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch { /* nicht unterstützt */ }
}

// Wiederholt fn, ohne dass sich langsame Abfragen überholen.
export function poll(fn, ms) {
  let busy = false;
  const run = async () => { if (busy) return; busy = true; try { await fn(); } finally { busy = false; } };
  setInterval(run, ms);
  return run;
}

// Holt neue Versionen ohne Zwischenspeicher und lädt kurz nach dem Öffnen einmal neu, wenn eine da ist.
// Später (mitten im Lauf) oder wenn gerade jemand etwas tut (busy), wird nie neu geladen.
const RELOAD_MS = 20000;
export function registerServiceWorker(busy = () => false) {
  const sw = navigator.serviceWorker;
  if (!sw) return;
  if (sw.controller) {
    sw.addEventListener('controllerchange', () => {
      if (performance.now() < RELOAD_MS && !busy() && !document.activeElement?.value) location.reload();
    }, { once: true });
  }
  sw.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}

// QR-Code mit Anlass-Code: …/#code=KISPI-XXXX-XXXX füllt das Feld aus. Der Teil nach # geht nie an den
// Webserver und verschwindet gleich aus der Adresszeile.
export function codeFromLink() {
  const code = new URLSearchParams(location.hash.slice(1)).get('code');
  if (!code) return;
  history.replaceState(null, '', location.pathname + location.search);
  $('sCode').value = code.trim().slice(0, 40).toUpperCase();
}
export const codeTyped = () => !!$('sCode').value;

// Einrichtung und Vollbild-Knopf für Wand und Mosaik
export function initScreen(start) {
  if (new URLSearchParams(location.search).has('reset')) store.del(SCREEN_KEY);
  $('fsBtn').addEventListener('click', () => {
    const el = document.documentElement;
    (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el);
    keepAwake();
  });
  document.addEventListener('fullscreenchange', () => show('fsBtn', !document.fullscreenElement));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });
  $('setupForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = $('sCode').value.trim().toUpperCase();
    $('setupBtn').disabled = true;
    try {
      await api({ action: 'state', secret: code });
      store.set(SCREEN_KEY, code);
      location.replace(location.pathname);
    } catch (ex) {
      setupError(connectError(ex));
    } finally { $('setupBtn').disabled = false; }
  });
  codeFromLink();
  registerServiceWorker(codeTyped);
  const code = eventCode();
  if (code) { show('setup', false); keepAwake(); start(code); } else show('setup', true);
}
export function setupError(message) {
  $('setupErr').textContent = message;
  show('setupErr', true);
  show('setup', true);
}
