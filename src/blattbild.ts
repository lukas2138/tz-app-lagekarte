// Schadenkonto-Blatt (blatt.ts) als Bild für Anzeige und PDF. Übernommen aus tz-app-schadenkonten (src/export.ts).

import { blattSvg } from './blatt';
import type { Schadenkonto } from './quellen/konto';
import schrift400 from './assets/fonts/roboto-slab-latin-400-normal.woff2?url';
import schrift700 from './assets/fonts/roboto-slab-latin-700-normal.woff2?url';

let schriftCache: string | null = null;

async function alsDataUrl(url: string): Promise<string> {
  const b = await (await fetch(url)).blob();
  return new Promise((ok, fehler) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => fehler(r.error);
    r.readAsDataURL(b);
  });
}

/** @font-face-Regeln mit eingebetteter Schrift – nötig, damit das Blatt als Bild richtig gezeichnet wird */
async function schriftCss(): Promise<string> {
  if (!schriftCache) {
    const [r, b] = await Promise.all([alsDataUrl(schrift400), alsDataUrl(schrift700)]);
    schriftCache =
      `@font-face{font-family:'Roboto Slab';font-weight:400;src:url(${r}) format('woff2');}` +
      `@font-face{font-family:'Roboto Slab';font-weight:700;src:url(${b}) format('woff2');}`;
  }
  return schriftCache;
}

/** Das Blatt misst Texte mit der Schrift der Seite; sie muss vorher geladen sein */
const schriftBereit = (): Promise<unknown> => Promise.all([400, 700].map((g) => document.fonts.load(`${g} 20px 'Roboto Slab'`))).catch(() => undefined);

/** Blatt als SVG zur Anzeige */
export async function blattAnzeige(k: Schadenkonto): Promise<string> {
  await schriftBereit();
  return (await blattSvg(k)).svg;
}

const warte = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Blatt als PNG, Vorgabe 200 dpi */
export async function blattPng(k: Schadenkonto, breite = 1654): Promise<Uint8Array> {
  await schriftBereit();
  const { svg } = await blattSvg(k, { schriftCss: await schriftCss() });
  const hoehe = Math.round((breite * 297) / 210);
  // feste Pixelgröße statt mm: zuverlässig in allen Browsern beim Zeichnen auf ein Canvas
  const url = URL.createObjectURL(new Blob([svg.replace('width="210mm" height="297mm"', `width="${breite}" height="${hoehe}"`)], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    await new Promise<void>((ok, fehler) => {
      img.onload = () => ok();
      img.onerror = () => fehler(new Error(`Das Blatt zu Schadenkonto ${k.nr} konnte nicht gezeichnet werden.`));
      img.src = url;
    });
    await img.decode().catch(() => undefined);
    const c = document.createElement('canvas');
    c.width = breite;
    c.height = hoehe;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('Canvas wird nicht unterstützt.');
    // Zweimal zeichnen: manche Browser laden eingebettete Schriften erst beim ersten Zeichnen.
    ctx.drawImage(img, 0, 0, breite, hoehe);
    await warte(60);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, breite, hoehe);
    ctx.drawImage(img, 0, 0, breite, hoehe);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
    if (!blob) throw new Error('Das Blatt konnte nicht erzeugt werden.');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}
