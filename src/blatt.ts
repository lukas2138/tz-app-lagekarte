// Erzeugt das Schadenkonto als A4-SVG (210 × 297 mm). Übernommen aus tz-app-schadenkonten (src/blatt.ts), damit das Blatt gleich aussieht;
// Änderungen dort hier nachziehen. Nur die Quelle der Zeichen ist eine andere (zeichen.json statt einzelner SVG-Dateien).
// Rahmen, Feldaufteilung, roter Kreis und Beschriftungen sind 1:1 aus der Vorlage
// „lagekarte_schadenkonto_a4“ übernommen (Koordinaten aus dem PDF-Inhaltsstrom).

import { zeichen, zeichenGruppe } from './zeichen';
import type { Eintrag, QrBausteine, Schadenkonto, Staerke, ZeichenBox } from './quellen/konto';

const U = (0.12 * 25.4) / 72; // mm je Einheit des Vorlagen-PDFs
const PT = 25.4 / 72; // mm je Punkt
const GRAU = '#9a9a9a';
const SCHRIFT = "'Roboto Slab', 'DejaVu Serif', serif";

/** Linien der Vorlage (x, y, Breite, Höhe) in Vorlagen-Einheiten (Ursprung unten links) */
const LINIEN: ReadonlyArray<readonly [number, number, number, number]> = [
  // Kopf
  [189, 6776.67, 4582, 4],
  [189, 5596.67, 4582, 4],
  [189, 5596.67, 4, 1184],
  [1370, 5596.67, 4, 1184],
  [4767, 5596.67, 4, 1184],
  [1374, 6478.67, 3393, 4],
  [1374, 6184.67, 3393, 4],
  [1374, 5890.67, 3393, 4],
  // Tabelle Schäden / Kräfte
  [189, 5477.67, 4582, 4],
  [189, 394.668, 4582, 4],
  [189, 394.668, 4, 5087],
  [2478, 394.668, 4, 5087],
  [4767, 394.668, 4, 5087],
];

interface SpaltenBereich {
  x: number;
  b: number;
}

// Bereiche in mm (aus den Linien abgeleitet)
const KOPF_X = 1374 * U; // Beginn der rechten Kopfspalte
const KOPF_BREITE = (4767 - 1374) * U;
const oben = (y: number): number => 297 - y * U;
const ZEILEN_OBEN = [oben(6780.67), oben(6482.67), oben(6188.67), oben(5894.67)] as const;
const ZEILEN_H = 294 * U;
const KREIS = { x: 782.5 * U, y: oben(6186.67), r: 531.25 * U };
const SPALTE_SCHAEDEN: SpaltenBereich = { x: 193 * U, b: 2285 * U };
const SPALTE_KRAEFTE: SpaltenBereich = { x: 2482 * U, b: 2285 * U };
const TAB_OBEN = oben(5477.67);
const INHALT_OBEN = TAB_OBEN + 10; // unter der Überschrift
const INHALT_UNTEN = oben(398.668) - 1.5;
const ABSTAND = 4;

/** Sichtbarer Bereich des Zeichens als Anteil der Kantenlänge */
function zeichenBox(id: string): ZeichenBox {
  const z = zeichen(id);
  return z ? { y0: z.b[1] / 256, y1: z.b[3] / 256 } : { y0: 0.25, y1: 0.75 };
}

// ---------- Textmessung ----------
let messCtx: CanvasRenderingContext2D | null = null;

function textBreite(text: string, groesseMm: number, fett = false): number {
  if (!messCtx) {
    messCtx = document.createElement('canvas').getContext('2d');
    if (!messCtx) throw new Error('Canvas wird nicht unterstützt.');
  }
  messCtx.font = `${fett ? 700 : 400} 100px 'Roboto Slab', serif`;
  return (messCtx.measureText(text).width / 100) * groesseMm;
}

function umbrechen(text: string, groesse: number, breite: number, fett = false): string[] {
  const zeilen: string[] = [];
  for (const absatz of text.split(/\r?\n/)) {
    const woerter = absatz.split(/\s+/).filter(Boolean);
    if (!woerter.length) {
      zeilen.push('');
      continue;
    }
    let z = '';
    for (let w of woerter) {
      // überlange Wörter hart trennen
      while (textBreite(w, groesse, fett) > breite && w.length > 1) {
        let i = w.length - 1;
        while (i > 1 && textBreite(w.slice(0, i), groesse, fett) > breite) i--;
        if (z) {
          zeilen.push(z);
          z = '';
        }
        zeilen.push(w.slice(0, i));
        w = w.slice(i);
      }
      const probe = z ? z + ' ' + w : w;
      if (textBreite(probe, groesse, fett) <= breite) z = probe;
      else {
        if (z) zeilen.push(z);
        z = w;
      }
    }
    zeilen.push(z);
  }
  while (zeilen.length && zeilen[zeilen.length - 1] === '') zeilen.pop();
  return zeilen;
}

/** Schriftgröße so weit verkleinern, dass der Text in die Breite passt; notfalls kürzen. */
function passend(text: string, start: number, min: number, breite: number, fett = false): { t: string; g: number } {
  let g = start;
  while (g > min && textBreite(text, g, fett) > breite) g -= 0.1;
  let t = text;
  if (textBreite(t, g, fett) > breite) {
    while (t.length > 1 && textBreite(t + '…', g, fett) > breite) t = t.slice(0, -1);
    t += '…';
  }
  return { t, g };
}

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r3 = (n: number): number => Math.round(n * 1000) / 1000;

interface TextOptionen {
  fett?: boolean;
  farbe?: string;
  anker?: 'start' | 'middle' | 'end';
}

function text(x: number, y: number, groesse: number, inhalt: string, opt: TextOptionen = {}): string {
  const { fett = false, farbe = '#000', anker = 'start' } = opt;
  return `<text x="${r3(x)}" y="${r3(y)}" font-family="${SCHRIFT}" font-size="${r3(groesse)}" font-weight="${
    fett ? 700 : 400
  }" fill="${farbe}" text-anchor="${anker}">${esc(inhalt)}</text>`;
}

export interface StaerkeTeile {
  /** „F/UF/H=“ */
  vorn: string;
  /** Gesamtstärke (wird unterstrichen) */
  gesamt: string;
}

/** Stärke in der Schreibweise F/UF/H=Gesamt – oder null, wenn nichts eingetragen ist. */
export function staerkeTeile(st: Staerke | undefined): StaerkeTeile | null {
  if (!st || st.every((v) => v.trim() === '')) return null;
  const [f, u, h] = st.map((v) => Number(v) || 0) as [number, number, number];
  return { vorn: `${f}/${u}/${h}=`, gesamt: String(f + u + h) };
}

export function staerkeText(st: Staerke | undefined): string {
  const t = staerkeTeile(st);
  return t ? t.vorn + t.gesamt : '';
}

// ---------- Spalteninhalt ----------
interface Textzeile {
  t: string;
  fett: boolean;
}

interface Masse {
  schrift: number;
  anzahlGr: number;
  stGr: number;
  anzahl: string;
  textX: number;
  zeilen: Textzeile[];
  st: StaerkeTeile | null;
  /** sichtbare Höhe des Zeichens */
  vh: number;
  /** Abstand vom Zeichenrand bis zum sichtbaren Bereich */
  off: number;
  /** Höhe des Eintrags */
  h: number;
}

function eintragMasse(e: Eintrag, S: number, spaltenBreite: number, mitStaerke: boolean, box: ZeichenBox): Masse {
  const schrift = Math.min(4, Math.max(2.6, S * 0.16));
  const anzahlGr = Math.min(8, Math.max(3.5, S * 0.36));
  const stGr = Math.min(3.8, Math.max(2.4, S * 0.16));
  const anzahl = e.n.trim();
  const anzahlB = anzahl ? textBreite(anzahl, anzahlGr, true) + 2 : 0;
  const textX = 3 + S + 3 + anzahlB;
  const tb = Math.max(10, spaltenBreite - textX - 2.5);
  const zeilen: Textzeile[] = [
    ...(e.f ? umbrechen(e.f, schrift, tb, true).map((t) => ({ t, fett: true })) : []),
    ...(e.t ? umbrechen(e.t, schrift, tb).map((t) => ({ t, fett: false })) : []),
  ];
  const st = mitStaerke ? staerkeTeile(e.st) : null;
  const vh = S * (box.y1 - box.y0);
  const zeichenH = vh + (st ? stGr * 1.5 : 0);
  const textH = zeilen.length * schrift * 1.25;
  return { schrift, anzahlGr, stGr, anzahl, textX, zeilen, st, vh, off: S * box.y0, h: Math.max(zeichenH, textH, S * 0.45) };
}

/** Verteilt die Einträge auf n Teilspalten; liefert die Startindizes oder null, wenn es nicht passt. */
function verteilen(masse: Masse[], n: number, verfuegbar: number): number[] | null {
  const starts = [0];
  let h = 0;
  for (const [i, m] of masse.entries()) {
    const add = (h ? ABSTAND : 0) + m.h;
    if (h + add > verfuegbar) {
      if (starts.length >= n || m.h > verfuegbar) return null;
      starts.push(i);
      h = m.h;
    } else h += add;
  }
  return starts;
}

interface Layout {
  S: number;
  masse: Masse[];
  starts: number[];
  /** Breite einer Teilspalte */
  b: number;
  ueberlauf: boolean;
}

function layoutSpalte(
  eintraege: Eintrag[],
  spaltenBreite: number,
  mitStaerke: boolean,
  boxen: ZeichenBox[],
  unten: number
): Layout {
  const verfuegbar = unten - INHALT_OBEN;
  const messen = (S: number, b: number): Masse[] =>
    eintraege.map((e, i) => eintragMasse(e, S, b, mitStaerke, boxen[i] ?? { y0: 0, y1: 1 }));
  // erst eine Teilspalte mit großen Zeichen, bei vielen Einträgen zwei Teilspalten
  const stufen: ReadonlyArray<readonly [number, number, number]> = [
    [1, 34, 12],
    [2, 22, 7],
  ];
  for (const [n, sMax, sMin] of stufen) {
    const b = spaltenBreite / n;
    for (let S = sMax; S >= sMin; S -= 0.5) {
      const masse = messen(S, b);
      const starts = verteilen(masse, n, verfuegbar);
      if (starts) return { S, masse, starts, b, ueberlauf: false };
    }
  }
  // passt nicht: kleinste Größe, zwei Teilspalten, Rest wird abgeschnitten
  const S = 7;
  const b = spaltenBreite / 2;
  const masse = messen(S, b);
  const starts = [0];
  let h = 0;
  for (const [i, m] of masse.entries()) {
    const add = (h ? ABSTAND : 0) + m.h;
    if (h + add > verfuegbar && starts.length < 2) {
      starts.push(i);
      h = m.h;
    } else h += add;
  }
  return { S, masse, starts, b, ueberlauf: true };
}

async function spalteSvg(
  eintraege: Eintrag[],
  spalte: SpaltenBereich,
  mitStaerke: boolean,
  unten = INHALT_UNTEN
): Promise<{ svg: string; ueberlauf: boolean }> {
  if (!eintraege.length) return { svg: '', ueberlauf: false };
  const boxen = await Promise.all(eintraege.map((e) => Promise.resolve(zeichenBox(e.z))));
  const { S, masse, starts, b, ueberlauf } = layoutSpalte(eintraege, spalte.b, mitStaerke, boxen, unten);
  const teile: string[] = [];
  let y = INHALT_OBEN;
  let xs = spalte.x;
  for (const [i, e] of eintraege.entries()) {
    const m = masse[i];
    if (!m) continue;
    const tsp = starts.indexOf(i);
    if (tsp > 0) {
      xs = spalte.x + b * tsp;
      y = INHALT_OBEN;
    }
    if (y + m.vh > unten + 0.5) continue;
    const x0 = xs + 3;
    if (e.z) {
      const tz = zeichen(e.z);
      if (tz) teile.push(`<svg x="${r3(x0)}" y="${r3(y - m.off)}" width="${r3(S)}" height="${r3(S)}" viewBox="0 0 256 256" overflow="visible">${zeichenGruppe(tz)}</svg>`);
      else {
        teile.push(
          `<rect x="${r3(x0)}" y="${r3(y)}" width="${r3(S)}" height="${r3(m.vh)}" fill="none" stroke="#c00" stroke-dasharray="1 1" stroke-width="0.3"/>`
        );
      }
    }
    // Stärkeangabe unter dem Zeichen: F/UF/H=Gesamt, Gesamt unterstrichen
    if (m.st) {
      const wv = textBreite(m.st.vorn, m.stGr);
      const wg = textBreite(m.st.gesamt, m.stGr);
      const sx = x0 + S / 2 - (wv + wg) / 2;
      const by = y + m.vh + m.stGr * 1.15;
      const ly = by + m.stGr * 0.18;
      teile.push(text(sx, by, m.stGr, m.st.vorn));
      teile.push(text(sx + wv, by, m.stGr, m.st.gesamt));
      teile.push(
        `<line x1="${r3(sx + wv)}" y1="${r3(ly)}" x2="${r3(sx + wv + wg)}" y2="${r3(ly)}" stroke="#000" stroke-width="${r3(m.stGr * 0.08)}"/>`
      );
    }
    if (m.anzahl) teile.push(text(x0 + S + 3, y + m.vh / 2 + m.anzahlGr * 0.36, m.anzahlGr, m.anzahl, { fett: true }));
    if (m.zeilen.length) {
      const blockH = m.zeilen.length * m.schrift * 1.25;
      let ty = y + Math.max(0, (m.vh - blockH) / 2) + m.schrift * 0.95;
      for (const z of m.zeilen) {
        if (ty > unten) break;
        teile.push(text(xs + m.textX, ty, m.schrift, z.t, { fett: z.fett }));
        ty += m.schrift * 1.25;
      }
    }
    y += m.h + ABSTAND;
  }
  return { svg: teile.join(''), ueberlauf };
}

// ---------- Gesamtblatt ----------
export interface BlattOptionen {
  /** @font-face-Regeln mit eingebetteter Schrift (für den Export als Bild) */
  schriftCss?: string;
  /** QR-Code unten rechts */
  qr?: QrBausteine | null;
}

export async function blattSvg(k: Schadenkonto, opt: BlattOptionen = {}): Promise<{ svg: string; ueberlauf: boolean }> {
  const t: string[] = [];
  t.push(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="210mm" height="297mm" viewBox="0 0 210 297">`
  );
  if (opt.schriftCss) t.push(`<defs><style>${opt.schriftCss}</style></defs>`);
  t.push('<rect x="0" y="0" width="210" height="297" fill="#fff"/>');

  // Vorlage (Originalkoordinaten)
  t.push(`<g transform="matrix(${U},0,0,${-U},0,297)">`);
  t.push('<rect x="193" y="5601.67" width="1177" height="1175" fill="#ff0000"/>');
  t.push('<circle cx="782.5" cy="6186.67" r="531.25" fill="#ff0000" stroke="#000" stroke-width="33.3333"/>');
  for (const [x, y, w, h] of LINIEN) t.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#000"/>`);
  t.push('</g>');

  // Feldbeschriftungen der Vorlage (14 pt, grau)
  const lg = 14.04 * PT;
  const lx = 170.04 * PT;
  t.push(text(lx, 297 - 799.88 * PT, lg, 'Schadenstelle', { fett: true, farbe: GRAU }));
  t.push(text(lx, 297 - 728.84 * PT, lg, 'Führungskraft', { fett: true, farbe: GRAU }));
  t.push(text(lx, 297 - 693.56 * PT, lg, 'Fm-Verbindung', { fett: true, farbe: GRAU }));

  // Spaltenüberschriften (18 pt)
  const hg = 18 * PT;
  const hy = 297 - 640.04 * PT;
  t.push(text(SPALTE_SCHAEDEN.x + SPALTE_SCHAEDEN.b / 2, hy, hg, 'Schäden', { fett: true, anker: 'middle' }));
  t.push(text(SPALTE_KRAEFTE.x + SPALTE_KRAEFTE.b / 2, hy, hg, 'Kräfte', { fett: true, anker: 'middle' }));

  // Nummer im Kreis
  const nr = k.nr.trim();
  if (nr) {
    const { t: nt, g } = passend(nr, nr.length <= 2 ? 26 : 20, 6, KREIS.r * 1.55, true);
    t.push(text(KREIS.x, KREIS.y + g * 0.36, g, nt, { fett: true, farbe: '#fff', anker: 'middle' }));
  }

  // Kopffelder (Freitext)
  const vx = lx;
  const vb = KOPF_X + KOPF_BREITE - vx - 2;
  const wert = (s: string, yOben: number): void => {
    if (!s) return;
    const { t: tt, g } = passend(s, 4.2, 2.8, vb);
    t.push(text(vx, yOben + 10.2, g, tt));
  };
  // Schadenstelle: erste Zeile im beschrifteten Feld, zu langer Text und weitere Zeilen im Feld darunter
  const st = k.st.split(/\r?\n/);
  const erste = umbrechen(st[0] ?? '', 4.2, vb);
  const rest = [erste.slice(1).join(' '), ...st.slice(1)].join(' ').trim();
  wert(erste[0] ?? '', ZEILEN_OBEN[0]);
  if (rest) {
    const zeilen = umbrechen(rest, 4.2, vb);
    if (zeilen.length <= 1) {
      t.push(text(vx, ZEILEN_OBEN[1] + ZEILEN_H / 2 + 1.5, 4.2, zeilen[0] ?? ''));
    } else {
      const klein = umbrechen(rest, 3.4, vb);
      const z1 = klein[0] ?? '';
      let z2 = klein[1] ?? '';
      if (klein.length > 2) z2 = passend(z2 + '…', 3.4, 3.4, vb).t;
      t.push(text(vx, ZEILEN_OBEN[1] + 5.0, 3.4, z1));
      t.push(text(vx, ZEILEN_OBEN[1] + 9.6, 3.4, z2));
    }
  }
  wert(k.el, ZEILEN_OBEN[2]);
  wert(k.fm, ZEILEN_OBEN[3]);

  // QR-Code unten rechts in der Spalte „Kräfte“; Größe nach Datenmenge (~0,3 mm je Modul),
  // damit er auch ausgedruckt mit dem Handy lesbar ist. Die Einträge der Spalte lassen den Platz frei.
  let qrSvgTeil = '';
  let untenKraefte = INHALT_UNTEN;
  if (opt.qr) {
    const module = Number(opt.qr.viewBox.split(' ')[2]) || 40; // inkl. Ruhezone
    const g = Math.min(34, Math.max(16, module * 0.3));
    const x = SPALTE_KRAEFTE.x + SPALTE_KRAEFTE.b - g - 1.5;
    const y = INHALT_UNTEN + 0.5 - g;
    qrSvgTeil = `<svg x="${r3(x)}" y="${r3(y)}" width="${r3(g)}" height="${r3(g)}" viewBox="${opt.qr.viewBox}">${opt.qr.inhalt}</svg>`;
    untenKraefte = y - 2;
  }

  const s = await spalteSvg(k.s, SPALTE_SCHAEDEN, false);
  const kr = await spalteSvg(k.k, SPALTE_KRAEFTE, true, untenKraefte);
  t.push(s.svg, kr.svg, qrSvgTeil);

  t.push('</svg>');
  return { svg: t.join(''), ueberlauf: s.ueberlauf || kr.ueberlauf };
}
