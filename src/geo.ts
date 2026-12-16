// Rechnen zwischen Koordinaten und Kartenpixeln (Web-Mercator, Kacheln 256 px) – für Passkreuze und PDF, unabhängig von Leaflet.

import type { Hintergrund, Punkt } from './typen';
import { nachUtm, utmText, vonUtm, zoneFuer } from './utm';

export interface KartenQuelle {
  name: string;
  /** {z}, {x}, {y} */
  url: string;
  /** höchste Zoomstufe des Anbieters */
  maxZoom: number;
  /** Quellenangabe als HTML (Karte) und Text (PDF) */
  html: string;
  text: string;
}

export const QUELLEN: Readonly<Record<Hintergrund, KartenQuelle>> = {
  osm: {
    name: 'OpenStreetMap',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    maxZoom: 19,
    html: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap-Mitwirkende</a>',
    text: '© OpenStreetMap-Mitwirkende (openstreetmap.org/copyright)',
  },
  basemap: {
    name: 'basemap.de',
    url: 'https://sgx.geodatenzentrum.de/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_farbe/default/GLOBAL_WEBMERCATOR/{z}/{y}/{x}.png',
    maxZoom: 18,
    html: `© <a href="https://basemap.de" target="_blank" rel="noopener">basemap.de</a> / <a href="https://www.bkg.bund.de" target="_blank" rel="noopener">BKG</a> (${new Date().getFullYear()}) <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>`,
    text: `© basemap.de / BKG (${new Date().getFullYear()}) CC BY 4.0`,
  },
};

export function nachPixel([lat, lng]: Punkt, zoom: number): [number, number] {
  const s = 256 * 2 ** zoom;
  const sin = Math.sin((lat * Math.PI) / 180);
  return [((lng + 180) / 360) * s, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s];
}

export function vonPixel([x, y]: [number, number], zoom: number): Punkt {
  const s = 256 * 2 ** zoom;
  const n = Math.PI - (2 * Math.PI * y) / s;
  return [(180 / Math.PI) * Math.atan(Math.sinh(n)), (x / s) * 360 - 180];
}

/** Meter je Pixel auf dieser Breite */
export const meterJePixel = (lat: number, zoom: number): number => (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (256 * 2 ** zoom);

export function entfernung([a1, b1]: Punkt, [a2, b2]: Punkt): number {
  const r = Math.PI / 180;
  const h = Math.sin(((a2 - a1) * r) / 2) ** 2 + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(((b2 - b1) * r) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
}
export const laenge = (p: readonly Punkt[]): number => p.slice(1).reduce((s, x, i) => s + entfernung(p[i] as Punkt, x), 0);

/** Fläche in m² (in der Ebene um den ersten Punkt, für Einsatzräume genau genug) */
export function flaeche(p: readonly Punkt[]): number {
  const o = p[0];
  if (!o || p.length < 3) return 0;
  const k = (Math.PI / 180) * 6371008.8;
  const c = Math.cos((o[0] * Math.PI) / 180);
  const q = p.map(([a, b]) => [(b - o[1]) * k * c, (a - o[0]) * k] as const);
  return Math.abs(q.reduce((s, [x, y], i) => { const n = q[(i + 1) % q.length] ?? [0, 0]; return s + x * n[1] - n[0] * y; }, 0)) / 2;
}

const zahl = (n: number, stellen: number): string => n.toLocaleString('de-DE', { maximumFractionDigits: stellen });
export const laengeText = (m: number): string => (m < 1000 ? `${zahl(m, m < 10 ? 1 : 0)} m` : `${zahl(m / 1000, 2)} km`);
export const flaecheText = (m2: number): string => (m2 < 10000 ? `${zahl(m2, 0)} m²` : m2 < 1e6 ? `${zahl(m2 / 10000, 2)} ha` : `${zahl(m2 / 1e6, 2)} km²`);

/** Mittelpunkt der Ecken */
export const mitte = (p: readonly Punkt[]): Punkt => [p.reduce((s, x) => s + x[0], 0) / p.length, p.reduce((s, x) => s + x[1], 0) / p.length];

/** Maßstabsleiste: gerade Zahl, höchstens `maxPixel` lang */
export function massstab(lat: number, zoom: number, maxPixel: number): { px: number; text: string } {
  const m = meterJePixel(lat, zoom);
  const max = m * maxPixel;
  const zehner = 10 ** Math.floor(Math.log10(max));
  const wert = [5, 2, 1].map((f) => f * zehner).find((w) => w <= max) ?? zehner;
  return { px: wert / m, text: wert >= 1000 ? `${wert / 1000} km` : `${wert} m` };
}

export interface Passkreuz {
  p: Punkt;
  text: string;
  links: boolean;
}

/** Vier Passkreuze auf runden UTM-Werten nahe den Ecken des Ausschnitts; leer, wenn der Ausschnitt dafür zu groß oder zu klein ist. */
export function passkreuze(m: Punkt, zoom: number, b: number, h: number): Passkreuz[] {
  if (zoom < 9 || b < 300 || h < 200) return [];
  const [cx, cy] = nachPixel(m, zoom);
  const zone = zoneFuer(m[1]);
  const ecke = (dx: number, dy: number): { ost: number; nord: number } => {
    const [a, l] = vonPixel([cx + dx, cy + dy], zoom);
    return nachUtm(a, l, zone);
  };
  const [rx, ro, ru] = [b / 2 - 26, h / 2 - 26, h / 2 - 44];
  const [lo, reo, lu, reu] = [ecke(-rx, -ro), ecke(rx, -ro), ecke(-rx, ru), ecke(rx, ru)];
  const west = Math.max(lo.ost, lu.ost);
  const ost = Math.min(reo.ost, reu.ost);
  const sued = Math.max(lu.nord, reu.nord);
  const nord = Math.min(lo.nord, reo.nord);
  const schritt = [50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10].find((s) => s <= (ost - west) / 8) ?? 10;
  const [w, e, s, n] = [Math.ceil(west / schritt), Math.floor(ost / schritt), Math.ceil(sued / schritt), Math.floor(nord / schritt)].map((x) => x * schritt) as [number, number, number, number];
  if (e <= w || n <= s) return [];
  return ([[w, n, true], [e, n, false], [w, s, true], [e, s, false]] as const).map(([o, no, links]) => {
    const p = vonUtm({ zone, ost: o, nord: no }, m[0] < 0);
    return { p, text: utmText({ ...nachUtm(p[0], p[1], zone), ost: o, nord: no }), links };
  });
}
