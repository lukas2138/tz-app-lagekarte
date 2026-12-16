// Aufteilung der Führungsharke für den schmalen Kasten: Stellen mit Zeichen und Linien, einmal für den Bildschirm (SVG) und einmal für die PDF.
// Eine Kette steht untereinander, unterstellte Stellen ohne eigene Unterstellte stehen zu dritt nebeneinander,
// Stellen mit eigenen Unterstellten untereinander an einem senkrechten Strang.

import type { Stelle } from './quellen/harke';
import { zeichen, zeichenGruppe, type Zeichen } from './zeichen';

export type Messen = (text: string, groesse: number) => number;

export interface Kasten {
  x: number;
  y: number;
  b: number;
  h: number;
  /** Zeichen nebeneinander: linke obere Ecke des sichtbaren Bereichs und Maßstab */
  z: { z: Zeichen; x: number; y: number; m: number; traeger: string }[];
  /** Textzeilen: Mitte, Grundlinie */
  t: { t: string; x: number; y: number; g: number; fett: boolean }[];
}

export interface Harkenbild {
  b: number;
  h: number;
  kaesten: Kasten[];
  linien: [x1: number, y1: number, x2: number, y2: number][];
}

const ABSTAND = 8;
const STRICH = 12;
const SCHRIFT = 12;

function umbrechen(text: string, breite: number, g: number, messen: Messen, max: number): string[] {
  const zeilen: string[] = [];
  let z = '';
  for (const wort of text.split(/\s+/).filter(Boolean)) {
    const probe = z ? `${z} ${wort}` : wort;
    if (messen(probe, g) <= breite || !z) z = probe;
    else {
      zeilen.push(z);
      z = wort;
    }
  }
  if (z) zeilen.push(z);
  const aus = zeilen.slice(0, max);
  return aus.map((t, i) => {
    let k = i === max - 1 && zeilen.length > max ? `${t} …` : t;
    if (messen(k, g) <= breite) return k;
    k = t;
    while (k.length > 1 && messen(`${k}…`, g) > breite) k = k.slice(0, -1);
    return `${k}…`;
  });
}

export function harkenbild(stellen: readonly Stelle[], breite: number, messen: Messen): Harkenbild {
  const kaesten: Kasten[] = [];
  const linien: Harkenbild['linien'] = [];
  const kinder = (id: string): Stelle[] => stellen.filter((s) => s.ueber === id);

  const kasten = (s: Stelle, x: number, y: number, b: number): Kasten => {
    const zs = [s.z, ...s.zusatz].map(zeichen).filter((z): z is Zeichen => !!z);
    const innen = b - 8;
    // gemeinsame Höhe, verkleinert, wenn die Zeichen nebeneinander nicht passen
    const voll = zs.reduce((sum, z) => sum + (z.b[2] - z.b[0]), 0) + Math.max(0, zs.length - 1) * 16;
    const m = zs.length ? Math.min(0.26, innen / voll) : 0;
    const zh = Math.max(0, ...zs.map((z) => (z.b[3] - z.b[1]) * m));
    let zx = x + b / 2 - (voll * m) / 2;
    const k: Kasten = { x, y, b, h: 0, z: [], t: [] };
    for (const [i, z] of zs.entries()) {
      k.z.push({ z, x: zx, y: y + 5 + zh - (z.b[3] - z.b[1]) * m, m, traeger: i === 0 && z.k === 'Führungsstellen' ? s.traeger.trim() : '' });
      zx += (z.b[2] - z.b[0] + 16) * m;
    }
    let ty = y + 5 + (zs.length ? zh + 3 : 0);
    const dazu = (text: string, g: number, fett: boolean, max: number): void => {
      for (const t of umbrechen(text.trim(), innen, g, messen, max)) {
        ty += g * 1.2;
        k.t.push({ t, x: x + b / 2, y: ty - g * 0.22, g, fett });
      }
    };
    dazu(s.name || s.ruf || (zs[0]?.n ?? 'ohne Namen'), SCHRIFT, false, 2);
    if (s.name && s.ruf) dazu(s.ruf, SCHRIFT - 1.5, false, 1);
    k.h = ty + 5 - y;
    kaesten.push(k);
    return k;
  };

  /** Zeichnet die Stelle und alles darunter in die Spalte ab x; liefert den eigenen Kasten und die Unterkante */
  const ast = (s: Stelle, x: number, b: number, y: number, tiefe: number): { k: Kasten; unten: number } => {
    const kb = Math.min(b, 124);
    const k = kasten(s, x + (b - kb) / 2, y, kb);
    const ks = tiefe > 12 ? [] : kinder(s.id);
    const mx = k.x + k.b / 2;
    let unten = k.y + k.h;
    const [einziges] = ks;
    if (!einziges) return { k, unten };
    if (ks.length === 1) {
      linien.push([mx, unten, mx, unten + STRICH]);
      return { k, unten: ast(einziges, x, b, unten + STRICH, tiefe + 1).unten };
    }
    if (ks.every((c) => !kinder(c.id).length)) {
      const n = Math.min(3, ks.length);
      const reihen = Math.ceil(ks.length / n);
      const rand = reihen > 1 ? 8 : 0;
      const cb = (b - rand - ABSTAND * (n - 1)) / n;
      let start = unten;
      linien.push([mx, unten, mx, unten + STRICH / 2]);
      for (let r = 0; r < reihen; r++) {
        const reihe = ks.slice(r * n, (r + 1) * n);
        const quer = start + STRICH / 2;
        const oben = start + STRICH;
        const mitten = reihe.map((_, i) => x + rand + i * (cb + ABSTAND) + cb / 2);
        const boxen = reihe.map((c, i) => kasten(c, x + rand + i * (cb + ABSTAND), oben, cb));
        linien.push([reihen > 1 ? x + 2 : Math.min(mx, ...mitten), quer, Math.max(r === 0 ? mx : 0, ...mitten), quer]);
        for (const cx of mitten) linien.push([cx, quer, cx, oben]);
        const hoch = Math.max(...boxen.map((c) => c.h));
        for (const c of boxen) c.h = hoch;
        if (r > 0) linien.push([x + 2, unten + STRICH / 2, x + 2, quer]);
        start = oben + hoch;
      }
      return { k, unten: start };
    }
    // Strang links, jede unterstellte Stelle mit ihrem eigenen Ast
    const strang = x + 2;
    const anfang = unten + STRICH / 2;
    linien.push([mx, unten, mx, anfang], [strang, anfang, mx, anfang]);
    unten += STRICH / 2;
    let letzte = anfang;
    for (const c of ks) {
      const a = ast(c, x + 12, b - 12, unten + ABSTAND, tiefe + 1);
      letzte = a.k.y + a.k.h / 2;
      linien.push([strang, letzte, a.k.x, letzte]);
      unten = a.unten;
    }
    linien.push([strang, anfang, strang, letzte]);
    return { k, unten };
  };

  let y = 0;
  for (const [i, s] of kinder('').entries()) y = ast(s, 0, breite, i ? y + ABSTAND : 0, 0).unten;
  return { b: breite, h: y + 1, kaesten, linien };
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const r1 = (n: number): number => Math.round(n * 10) / 10;

/** Harkenbild als SVG; Zeichen und Schrift immer schwarz auf weiß */
export function harkenSvg(h: Harkenbild): string {
  const teile = h.linien.map(([a, b, c, d]) => `<path d="M${r1(a)} ${r1(b)}L${r1(c)} ${r1(d)}" stroke="#000" stroke-width="1.6" stroke-linecap="square"/>`);
  for (const k of h.kaesten) {
    teile.push(`<rect x="${r1(k.x + 0.5)}" y="${r1(k.y + 0.5)}" width="${r1(k.b - 1)}" height="${r1(k.h - 1)}" rx="4" fill="#fff" stroke="#8b9297"/>`);
    for (const { z, x, y, m, traeger } of k.z) {
      teile.push(`<g transform="translate(${r1(x - z.b[0] * m)} ${r1(y - z.b[1] * m)}) scale(${m})">${zeichenGruppe(z)}${traeger ? `<text x="238" y="183" text-anchor="end" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="24">${esc(traeger)}</text>` : ''}</g>`);
    }
    for (const t of k.t) teile.push(`<text x="${r1(t.x)}" y="${r1(t.y)}" text-anchor="middle" font-size="${t.g}"${t.fett ? ' font-weight="700"' : ''} fill="#000">${esc(t.t)}</text>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r1(h.b)} ${r1(h.h)}" width="100%" role="img" aria-label="Führungsharke">${teile.join('')}</svg>`;
}
