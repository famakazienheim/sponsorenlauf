// Vollbild-Mosaik
import { $, fmt, api, poll, show, initScreen, setupError, connectError } from './common.js';
import { createMosaic, createLightbox } from './mosaic.js';
import { initNav } from './nav.js';
import { runClown, showTotal } from './party.js';

let refresh = () => {};
initNav({ onChange: () => refresh() });
initScreen((secret) => {
  show('mosaic', true); show('hud', true);
  const lightbox = createLightbox();
  let photos = [], last = null;
  const mosaic = createMosaic($('mosaic'), {
    cols: Math.round(Math.max(44, Math.min(76, innerWidth / 22))), onOpen: (p) => lightbox.open(p, photos) });
  refresh = poll(async () => {
    try {
      const j = await api({ action: 'gallery', secret, limit: 200 });
      photos = j.photos;
      $('eventName').textContent = j.state.name;
      showTotal(j.state.total);
      if (last !== null && j.state.total > last) runClown();
      last = j.state.total;
      $('sub').textContent = `Runden · ${fmt(photos.length)} Fotos im Mosaik`;
      show('hint', photos.length > 0);
      mosaic.setPhotos(photos);
    } catch (e) { if (e.status === 401) setupError(connectError(e)); }
  }, 20000);
  refresh();
});
