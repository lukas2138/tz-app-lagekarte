// Kartenbild für die PDF: lädt die Kacheln des sichtbaren Ausschnitts und setzt sie zu einem JPEG zusammen.

import { QUELLEN, nachPixel } from './geo';
import type { Hintergrund, Punkt } from './typen';

export interface Kartenbild {
  jpeg: Uint8Array;
  /** Zahl der Kacheln, die sich nicht laden ließen */
  fehlend: number;
}

function laden(url: string): Promise<HTMLImageElement | null> {
  return new Promise((ok) => {
    const i = new Image();
    const uhr = setTimeout(() => ok(null), 15000);
    i.crossOrigin = 'anonymous';
    i.onload = () => {
      clearTimeout(uhr);
      ok(i);
    };
    i.onerror = () => {
      clearTimeout(uhr);
      ok(null);
    };
    i.src = url;
  });
}

/** `b` × `h`: Ausschnitt in Kartenpixeln der Zoomstufe `zoom` um die Mitte `m` */
export async function kartenbild(quelle: Hintergrund, m: Punkt, zoom: number, b: number, h: number): Promise<Kartenbild> {
  const q = QUELLEN[quelle];
  const z = Math.min(Math.round(zoom), q.maxZoom);
  const f = 2 ** (z - zoom);
  const [cx, cy] = nachPixel(m, z);
  const [bz, hz] = [b * f, h * f];
  // kleine Ausschnitte vergrößert ausgeben, damit die Kartenschrift im Druck nicht verwaschen wird
  const s = Math.max(1, Math.min(3, 1600 / bz));
  const c = document.createElement('canvas');
  c.width = Math.round(bz * s);
  c.height = Math.round(hz * s);
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas wird nicht unterstützt.');
  ctx.fillStyle = '#e5e7eb';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = 'high';
  const [x0, y0] = [cx - bz / 2, cy - hz / 2];
  const n = 2 ** z;
  const auftraege: { url: string; x: number; y: number }[] = [];
  for (let ty = Math.max(0, Math.floor(y0 / 256)); ty <= Math.min(n - 1, Math.floor((y0 + hz) / 256)); ty++) {
    for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + bz) / 256); tx++) {
      auftraege.push({ url: q.url.replace('{z}', String(z)).replace('{x}', String(((tx % n) + n) % n)).replace('{y}', String(ty)), x: tx * 256 - x0, y: ty * 256 - y0 });
    }
  }
  let fehlend = 0;
  // höchstens vier gleichzeitig, die meisten liegen schon im Zwischenspeicher des Browsers
  const arbeiter = async (): Promise<void> => {
    for (let a = auftraege.shift(); a; a = auftraege.shift()) {
      const bild = await laden(a.url);
      if (bild) ctx.drawImage(bild, Math.floor(a.x * s), Math.floor(a.y * s), Math.ceil(256 * s) + 1, Math.ceil(256 * s) + 1);
      else fehlend++;
    }
  };
  await Promise.all([arbeiter(), arbeiter(), arbeiter(), arbeiter()]);
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.88));
  if (!blob) throw new Error('Das Kartenbild konnte nicht erzeugt werden.');
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), fehlend };
}
