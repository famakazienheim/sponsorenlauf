// Menü für alle Bildschirme: wechseln, Klassen vorschlagen, Runden und Fotos löschen.
// Nach dem Admin-Code bleibt es 30 Minuten in diesem Tab offen; der Server prüft den Code bei jeder Änderung.
import { api, eventCode, fmt } from './common.js';
import { photoCaption } from './mosaic.js';

const UNLOCK_MS = 30 * 60000;
const SS_KEY = 'sl.admin';
const SCREENS = [
  ['index.html', 'Rundenzähler', 'iPad-Posten: Runden mit oder ohne Foto'],
  ['wall.html', 'Motivationswand', 'Gesamtstand, Ranglisten, Collage und Mosaik'],
  ['mosaik.html', 'Foto-Mosaik', 'Alle Fotos ergeben zusammen den Clown'],
];
const HTML = `<div class="nv-pn">
  <form id="nvLock" class="nv-stack" autocomplete="off">
    <h2>Menü</h2>
    <p>Bitte den Admin-Code eingeben.</p>
    <label>Admin-Code<input id="nvCode" placeholder="ADMIN-XXXX-XXXX" autocapitalize="characters" spellcheck="false"></label>
    <p id="nvErr" class="nv-err hidden"></p>
    <div class="nv-row"><button type="button" class="nv-b" data-close>Abbrechen</button><button type="submit" class="nv-b pri">Entsperren</button></div>
  </form>
  <div id="nvMenu" class="nv-stack hidden">
    <h2>Bildschirm wählen</h2>
    <div class="nv-list" id="nvList"></div>
    <label>Vorschläge für «Wer läuft?» (mit Komma getrennt)<textarea id="nvClasses" rows="2" placeholder="1a, 1b, 2a, 2b"></textarea></label>
    <p id="nvMsg" class="hidden"></p>
    <div class="nv-row">
      <button type="button" class="nv-b" id="nvLogout">Admin abmelden</button>
      <button type="button" class="nv-b" id="nvFix">Runden korrigieren</button>
      <button type="button" class="nv-b" id="nvSave">Vorschläge speichern</button>
      <button type="button" class="nv-b pri" data-close>Schliessen</button>
    </div>
  </div>
  <div id="nvFixBox" class="nv-stack hidden">
    <h2>Letzte Runden</h2>
    <p>Falsch gezählte Runde löschen oder nur das Foto entfernen. Gelöschte Fotos sind endgültig weg.</p>
    <p id="nvFixMsg" class="nv-err hidden"></p>
    <div class="nv-laps" id="nvLaps"></div>
    <div class="nv-row"><button type="button" class="nv-b nv-danger" id="nvReset">Alles auf 0 setzen</button><button type="button" class="nv-b" id="nvBack">Zurück</button><button type="button" class="nv-b pri" data-close>Schliessen</button></div>
  </div>
  <div id="nvResetBox" class="nv-stack hidden">
    <h2>Alles auf 0 setzen?</h2>
    <p id="nvResetInfo"></p>
    <p>Gelöscht werden alle Runden und alle Fotos, auf allen iPads und auf der Wand. Klassen, Codes und eingerichtete Geräte bleiben. Das lässt sich nicht rückgängig machen.</p>
    <p id="nvResetMsg" class="nv-err hidden"></p>
    <div class="nv-row"><button type="button" class="nv-b" id="nvResetBack">Abbrechen</button><button type="button" class="nv-b nv-danger sure" id="nvResetGo">Ja, alles auf 0</button></div>
  </div>
</div>`;

function session() {
  try { const s = JSON.parse(sessionStorage.getItem(SS_KEY)); return s && s.until > Date.now() ? s : null; } catch { return null; }
}
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

export function initNav({ button = true, onChange = () => {} } = {}) {
  const ov = el('div', { className: 'nv-ov overlay-any hidden', innerHTML: HTML });
  ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Menü');
  document.body.appendChild(ov);
  const $ = (id) => ov.querySelector('#' + id);
  const page = (id) => ['nvLock', 'nvMenu', 'nvFixBox', 'nvResetBox'].forEach((x) => $(x).classList.toggle('hidden', x !== id));
  const say = (id, text, cls = 'nv-err') => { $(id).textContent = text; $(id).className = text ? cls : 'hidden'; };
  const here = location.pathname.split('/').pop() || 'index.html';

  SCREENS.forEach(([href, title, sub]) => $('nvList').append(
    el('a', { href, className: 'nv-it' + (href === here ? ' cur' : '') },
      el('b', { textContent: title + (href === here ? ' (aktuell)' : '') }), el('span', { textContent: sub }))));

  function lock(message = '') {
    try { sessionStorage.removeItem(SS_KEY); } catch { /* egal */ }
    page('nvLock'); $('nvCode').value = ''; say('nvErr', message);
    setTimeout(() => $('nvCode').focus(), 50);
  }
  // Alle geschützten Aufrufe: bei abgelaufener Sitzung zurück zum Code
  async function admin(payload, msgId) {
    const s = session();
    if (!s) { lock('Bitte den Admin-Code nochmals eingeben.'); return null; }
    try { return await api({ ...payload, secret: eventCode(), admin: s.admin }); } catch (e) {
      if (e.status === 403) lock('Admin-Code ungültig.'); else say(msgId, 'Das hat nicht geklappt. Bitte Verbindung prüfen.');
      return null;
    }
  }
  async function showMenu() {
    page('nvMenu'); say('nvMsg', '');
    try { $('nvClasses').value = (await api({ action: 'state', secret: eventCode() })).state.classes.join(', '); } catch { say('nvMsg', 'Keine Verbindung zum Server.'); }
  }
  function open() { ov.classList.remove('hidden'); if (session()) showMenu(); else lock(); }
  function close() { ov.classList.add('hidden'); }

  $('nvLock').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = $('nvCode').value.trim().toUpperCase();
    if (!eventCode()) return say('nvErr', 'Dieses Gerät ist noch nicht eingerichtet (Anlass-Code fehlt).');
    try {
      await api({ action: 'admin_check', secret: eventCode(), admin: code });
      sessionStorage.setItem(SS_KEY, JSON.stringify({ admin: code, until: Date.now() + UNLOCK_MS }));
      showMenu();
    } catch (ex) { say('nvErr', ex.status === 403 ? 'Falscher Admin-Code.' : 'Keine Verbindung zum Server.'); }
  });
  $('nvSave').addEventListener('click', async () => {
    const classes = $('nvClasses').value.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
    const j = await admin({ action: 'set_classes', classes }, 'nvMsg');
    if (j) { say('nvMsg', 'Gespeichert: ' + (j.state.classes.join(', ') || '(keine)'), 'nv-ok'); onChange(); }
  });

  // Löschen braucht zwei Tipper auf denselben Knopf
  function deleteButton(label, payload) {
    const b = el('button', { type: 'button', className: 'nv-b', textContent: label });
    b.addEventListener('click', async () => {
      if (!b.classList.contains('sure')) {
        b.classList.add('sure'); b.textContent = 'Sicher?';
        setTimeout(() => { b.classList.remove('sure'); b.textContent = label; }, 4000);
        return;
      }
      b.disabled = true;
      if (await admin(payload, 'nvFixMsg')) { onChange(); showLaps(); } else b.disabled = false;
    });
    return b;
  }
  async function showLaps() {
    say('nvFixMsg', '');
    const j = await admin({ action: 'admin_laps', limit: 60 }, $('nvFixBox').classList.contains('hidden') ? 'nvMsg' : 'nvFixMsg');
    if (!j) return;
    page('nvFixBox');
    $('nvLaps').replaceChildren(...j.laps.map((l) => el('div', { className: 'nv-lap' },
      l.thumb ? el('img', { src: l.thumb, alt: 'Foto' }) : el('i'),
      el('span', { textContent: photoCaption(l) }),
      el('span', { className: 'nv-row' },
        ...(l.thumb ? [deleteButton('Foto löschen', { action: 'delete_photo', id: l.id })] : []),
        deleteButton('Runde löschen', { action: 'delete_lap', id: l.id })))));
    if (!j.laps.length) $('nvLaps').textContent = 'Noch keine Runden.';
  }
  $('nvReset').addEventListener('click', async () => {
    say('nvResetMsg', ''); $('nvResetGo').disabled = false; $('nvResetInfo').textContent = '';
    page('nvResetBox');
    try {
      const { state } = await api({ action: 'state', secret: eventCode() });
      $('nvResetInfo').textContent = `Im Moment gezählt: ${fmt(state.total)} Runden, ${fmt(state.photos)} Fotos.`;
    } catch { say('nvResetMsg', 'Keine Verbindung zum Server.'); }
  });
  $('nvResetGo').addEventListener('click', async () => {
    $('nvResetGo').disabled = true;
    const j = await admin({ action: 'reset_event' }, 'nvResetMsg');
    if (!j) { $('nvResetGo').disabled = false; return; }
    onChange();
    $('nvLaps').replaceChildren();
    page('nvFixBox');
    await showLaps();
    if (session()) say('nvFixMsg', 'Alles steht wieder auf 0.', 'nv-ok');
  });
  $('nvResetBack').addEventListener('click', () => page('nvFixBox'));
  $('nvFix').addEventListener('click', showLaps);
  $('nvBack').addEventListener('click', showMenu);
  $('nvLogout').addEventListener('click', () => { lock(); close(); });
  ov.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  if (button) {
    const b = el('button', { type: 'button', className: 'nv-btn', textContent: '☰ Menü' });
    b.addEventListener('click', open);
    document.body.appendChild(b);
  }
  return { open };
}
