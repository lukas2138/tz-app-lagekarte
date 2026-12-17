// PDF der Lagekarte mit pdf-lib: Seite 1 in DIN A3 quer mit demselben Aufbau wie am Bildschirm, danach ein Blatt DIN A4 hoch je Schadenkonto.
// Text und Zeichen sind Vektoren, nur das Kartenbild und die Schadenkonto-Blätter sind Bilder.
// Die ganze Lage steckt als Datei „tz-lagekarte.json“ in der PDF, damit sich ein Stand später wieder öffnen lässt.

import {
  PDFDocument, PDFNumber, PDFOperator, PDFOperatorNames, StandardFonts, appendBezierCurve, clip, clipEvenOdd, closePath, concatTransformationMatrix, degrees, endPath, fill,
  fillAndStroke, lineTo, moveTo, popGraphicsState, pushGraphicsState, rgb, setFillingRgbColor, setLineWidth, setStrokingRgbColor, stroke,
  type PDFFont, type PDFPage,
} from 'pdf-lib';
import type { StaerkeTeile } from './blatt';
import { blattPng } from './blattbild';
import { PDF_DATEN, dateiInhalt } from './einlesen';
import { QUELLEN, massstab, meterJePixel, mitte, nachPixel, passkreuze } from './geo';
import { harkenbild } from './harkenbild';
import { GRUPPEN, einheitName, einheitenIn, kontoInhalt, kurzeZeit, legende, nachNummer, staerkeVorOrt, summe } from './inhalt';
import { kartenbild } from './kacheln';
import { datenEinbetten } from './pdfdaten';
import type { Lage, Punkt } from './typen';
import { zeichen, type Zeichen } from './zeichen';
import { taktisch, uhrzeit } from './zeit';

/** A3 quer in pt */
const SEITE = { b: 1190.55, h: 841.89 };
const A4 = { b: 595.28, h: 841.89 };

type Farbe = ReturnType<typeof rgb>;
const hex = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
const farbe = (h: string): Farbe => rgb(...hex(h));
const SCHWARZ = rgb(0, 0, 0);
const WEISS = rgb(1, 1, 1);
const BLAU = farbe('#003399');
const GRAU = farbe('#dadfe1');
const GELB = farbe('#efe64a');
const ROT = farbe('#ff0000');
const RAND = farbe('#8b9297');
const TEXTGRAU = farbe('#444444');

const ERSATZ: Record<string, string> = { '→': '->', '←': '<-', '⇒': '=>', '≥': '>=', '≤': '<=', '✓': 'v', '…': '...', '\t': '  ' };

function pfad(d: string): PDFOperator[] {
  return [...d.matchAll(/([MLCZ])([^MLCZ]*)/g)].map(([, art, werte]) => {
    const [a = 0, b = 0, c = 0, e = 0, f = 0, g = 0] = (werte ?? '').trim().split(/\s+/).map(Number);
    return art === 'M' ? moveTo(a, b) : art === 'L' ? lineTo(a, b) : art === 'C' ? appendBezierCurve(a, b, c, e, f, g) : closePath();
  });
}

interface TextOptionen {
  fett?: boolean;
  farbe?: Farbe;
  anker?: 'l' | 'm' | 'r';
}

/** Zeichnet in pt, gemessen von der linken oberen Seitenecke */
class Zeichner {
  private readonly bekannt: Set<number>;
  constructor(readonly page: PDFPage, readonly n: PDFFont, readonly b: PDFFont) {
    this.bekannt = new Set(n.getCharacterSet());
  }
  private y(y: number): number {
    return SEITE.h - y;
  }
  /** Ersetzt Zeichen, die die PDF-Standardschrift nicht kennt (z. B. Emojis) */
  private rein(t: string): string {
    let aus = '';
    for (const z of t.normalize('NFC')) {
      const cp = z.codePointAt(0) ?? 63;
      aus += this.bekannt.has(cp) ? z : (ERSATZ[z] ?? (cp < 32 ? ' ' : '?'));
    }
    return aus;
  }
  breite(t: string, g: number, fett = false): number {
    return (fett ? this.b : this.n).widthOfTextAtSize(this.rein(t), g);
  }
  text(t: string, x: number, y: number, g: number, o: TextOptionen = {}): void {
    const s = this.rein(t);
    if (!s.trim()) return;
    const b = o.anker && o.anker !== 'l' ? this.breite(s, g, o.fett) : 0;
    this.page.drawText(s, { x: x - (o.anker === 'm' ? b / 2 : o.anker === 'r' ? b : 0), y: this.y(y), size: g, font: o.fett ? this.b : this.n, color: o.farbe ?? SCHWARZ });
  }
  kurz(t: string, breite: number, g: number, fett = false): string {
    if (this.breite(t, g, fett) <= breite) return t;
    const z = [...t];
    while (z.length && this.breite(`${z.join('')}...`, g, fett) > breite) z.pop();
    return `${z.join('')}...`;
  }
  umbruch(t: string, breite: number, g: number, fett = false, max = 99): string[] {
    const aus: string[] = [];
    for (const absatz of t.split(/\r?\n/)) {
      let z = '';
      for (const wort of absatz.split(/\s+/).filter(Boolean)) {
        const probe = z ? `${z} ${wort}` : wort;
        if (this.breite(probe, g, fett) <= breite || !z) z = probe;
        else {
          aus.push(z);
          z = wort;
        }
      }
      if (z) aus.push(z);
    }
    const gekuerzt = aus.length > max;
    return aus.slice(0, max).map((z, i) => this.kurz(gekuerzt && i === max - 1 ? `${z} ...` : z, breite, g, fett));
  }
  flaeche(x: number, y: number, b: number, h: number, f: Farbe | undefined, rand?: Farbe, staerke = 0.7): void {
    this.page.drawRectangle({ x, y: this.y(y + h), width: b, height: h, ...(f ? { color: f } : {}), ...(rand ? { borderColor: rand, borderWidth: staerke } : {}) });
  }
  linie(x1: number, y1: number, x2: number, y2: number, staerke = 0.8, f: Farbe = SCHWARZ): void {
    this.page.drawLine({ start: { x: x1, y: this.y(y1) }, end: { x: x2, y: this.y(y2) }, thickness: staerke, color: f });
  }
  kreis(x: number, y: number, r: number, f: Farbe, rand: Farbe = SCHWARZ, staerke = 1.2): void {
    this.page.drawCircle({ x, y: this.y(y), size: r, color: f, borderColor: rand, borderWidth: staerke });
  }
  /** Nummer im Kreis wie auf dem Schadenkonto bzw. Memo */
  nummer(nr: string, x: number, y: number, r: number, f: Farbe, schrift: Farbe): void {
    this.kreis(x, y, r, f, SCHWARZ, r * 0.1);
    let g = r * 1.15;
    while (g > 3 && this.breite(nr, g, true) > r * 1.6) g -= 0.5;
    this.text(nr, x, y + g * 0.36, g, { fett: true, farbe: schrift, anker: 'm' });
  }
  /** Stärke F/UF/H=Gesamt, Gesamt unterstrichen; `x` ist der rechte bzw. linke Rand */
  staerke(s: StaerkeTeile, x: number, y: number, g: number, o: TextOptionen = {}): void {
    const bv = this.breite(s.vorn, g, o.fett);
    const bg = this.breite(s.gesamt, g, o.fett);
    const l = o.anker === 'r' ? x - bv - bg : o.anker === 'm' ? x - (bv + bg) / 2 : x;
    this.text(s.vorn, l, y, g, { ...o, anker: 'l' });
    this.text(s.gesamt, l + bv, y, g, { ...o, anker: 'l' });
    this.linie(l + bv, y + g * 0.16, l + bv + bg, y + g * 0.16, g * 0.06, o.farbe);
  }
  /** Vieleck oder Linienzug; `muster` = gestrichelt */
  zug(p: readonly [number, number][], o: { zu: boolean; fuellung?: Farbe; deckung?: number; linie: Farbe; staerke: number; muster?: boolean }): void {
    const d = p.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join('') + (o.zu ? 'Z' : '');
    this.page.drawSvgPath(d, {
      x: 0, y: SEITE.h, borderColor: o.linie, borderWidth: o.staerke, ...(o.muster ? { borderDashArray: [o.staerke * 3.5, o.staerke * 2] } : {}),
      ...(o.fuellung ? { color: o.fuellung, opacity: o.deckung ?? 1 } : {}),
    });
  }
  /** Taktisches Zeichen; (x, y) = Ort des Punktes (px, py) der Zeichenfläche, `m` = pt je Einheit, `dreh` in Grad im Uhrzeigersinn */
  zeichen(t: Zeichen, x: number, y: number, m: number, px = t.b[0], py = t.b[1], dreh = 0): void {
    const w = (dreh * Math.PI) / 180;
    const [c, s] = [Math.cos(w) * m, Math.sin(w) * m];
    // Zeichenfläche (y nach unten) → Seite (y nach oben)
    const ops: PDFOperator[] = [
      pushGraphicsState(),
      concatTransformationMatrix(c, -s, -s, -c, x - c * px + s * py, this.y(y) + s * px + c * py),
      PDFOperator.of(PDFOperatorNames.SetLineMiterLimit, [PDFNumber.of(4)]),
    ];
    for (const [d, fuellung, linie, staerke, ausschnitt] of t.f) {
      ops.push(pushGraphicsState());
      if (ausschnitt) ops.push(...pfad(ausschnitt), clipEvenOdd(), endPath());
      if (fuellung) ops.push(setFillingRgbColor(...hex(fuellung)));
      if (linie) ops.push(setStrokingRgbColor(...hex(linie)), setLineWidth(staerke));
      ops.push(...pfad(d), fuellung && linie ? fillAndStroke() : fuellung ? fill() : stroke(), popGraphicsState());
    }
    this.page.pushOperators(...ops, popGraphicsState());
  }
  ausschnitt(x: number, y: number, b: number, h: number, innen: () => void): void {
    this.page.pushOperators(pushGraphicsState(), moveTo(x, this.y(y)), lineTo(x + b, this.y(y)), lineTo(x + b, this.y(y + h)), lineTo(x, this.y(y + h)), closePath(), clip(), endPath());
    innen();
    this.page.pushOperators(popGraphicsState());
  }
}

/** Größter Maßstab zwischen `min` und 1, bei dem `hoehe(s)` in den Platz passt */
function einpassen(hoehe: (s: number) => number, platz: number, min: number): number {
  let s = 1;
  while (s > min && hoehe(s) > platz) s = Math.max(min, s - 0.03);
  return s;
}

const titel = (z: Zeichner, t: string, x: number, y: number, f: Farbe = SCHWARZ): void => z.text(t, x, y, 13, { fett: true, farbe: f });

function leiste(z: Zeichner, l: Lage, x: number, y: number, b: number, h: number): void {
  z.flaeche(x, y, b, h, BLAU);
  const st = staerkeVorOrt(l);
  const felder: { k: string; w: string; st?: StaerkeTeile }[] = [
    { k: l.wetter ? `Wetter${l.wetter.quelle === 'hand' ? ' (von Hand' : ' (DWD'}${l.wetter.zeit ? `, ${uhrzeit(l.wetter.zeit)})` : ')'}` : 'Wetter', w: l.wetter?.text ?? 'keine Angabe' },
    { k: 'Stand (DTG)', w: taktisch(l.geaendert) },
    { k: 'Stärke an der Einsatzstelle', w: st ? st.vorn + st.gesamt : 'keine Angabe', ...(st ? { st } : {}) },
  ];
  let r = x + b - 12;
  for (const f of felder.reverse()) {
    const g = f.w.length > 45 ? 11 : 14;
    const w = Math.min(b * 0.45, Math.max(z.breite(f.k, 8.5), z.breite(f.w, g, true)));
    const lx = r - w;
    z.text(f.k, lx, y + 14, 8.5, { farbe: WEISS });
    if (f.st) z.staerke(f.st, lx, y + 32, g, { fett: true, farbe: WEISS });
    else z.text(z.kurz(f.w, w + 1, g, true), lx, y + 32, g, { fett: true, farbe: WEISS });
    z.linie(lx - 12, y + 7, lx - 12, y + h - 7, 0.6, WEISS);
    r = lx - 24;
  }
  z.text('Einsatzbezeichnung', x + 12, y + 14, 8.5, { farbe: WEISS });
  const name = (l.einsatz.trim() || 'ohne Bezeichnung') + (l.uebung ? ' (ÜBUNG)' : '');
  let g = 18;
  while (g > 10 && z.breite(name, g, true) > r - x - 12) g -= 0.5;
  z.text(z.kurz(name, r - x - 12, g, true), x + 12, y + 33, g, { fett: true, farbe: WEISS });
}

function links(z: Zeichner, l: Lage, x: number, y: number, b: number, h: number): void {
  z.flaeche(x, y, b, h, GRAU);
  const [ix, ib] = [x + 8, b - 16];
  const kopf = 24;
  const einheiten = l.kraefte?.einheiten.length ?? 0;
  const gruppen = GRUPPEN.map((g) => ({ ...g, e: einheitenIn(l, g.sp) })).filter((g) => g.e.length);
  const krH = (s: number): number => kopf + (einheiten ? gruppen.reduce((sum, g) => sum + (17 + g.e.length * 22 + 5) * s, 0) : 20) + 6;
  const bild = l.harke?.stellen.length ? harkenbild(l.harke.stellen, (ib - 16) / 0.72, (t, g) => z.breite(t, g)) : null;
  const haH = (s: number): number => kopf + (bild ? bild.h * 0.72 * s : 20) + 8;
  const platz = h - 24;
  // beide Kästen gemeinsam verkleinern, bis sie untereinander passen
  const s = einpassen((m) => haH(m) + krH(m), platz, 0.3);

  // Führungsharke
  z.flaeche(ix, y + 8, ib, haH(s), WEISS, RAND);
  titel(z, 'Führungsharke', ix + 8, y + 8 + 17);
  if (l.harke) z.text(`Stand ${taktisch(l.harke.zeit)}`, ix + ib - 8, y + 8 + 16, 7.5, { anker: 'r', farbe: TEXTGRAU });
  if (bild) {
    const m = 0.72 * s;
    const [hx, hy] = [ix + ib / 2 - (bild.b * m) / 2, y + 8 + kopf];
    for (const [a, c, d, e] of bild.linien) z.linie(hx + a * m, hy + c * m, hx + d * m, hy + e * m, 1.2 * s);
    for (const k of bild.kaesten) {
      z.flaeche(hx + k.x * m, hy + k.y * m, k.b * m, k.h * m, WEISS, RAND, 0.6);
      for (const t of k.z) {
        z.zeichen(t.z, hx + t.x * m, hy + t.y * m, t.m * m);
        if (t.traeger) z.text(t.traeger, hx + (t.x + (238 - t.z.b[0]) * t.m) * m, hy + (t.y + (183 - t.z.b[1]) * t.m) * m, 24 * t.m * m, { fett: true, anker: 'r' });
      }
      for (const t of k.t) z.text(t.t, hx + t.x * m, hy + t.y * m, t.g * m, { anker: 'm', fett: t.fett });
    }
  } else z.text('keine Führungsharke übernommen', ix + 8, y + 8 + kopf + 12, 9, { farbe: TEXTGRAU });

  // Kräfteübersicht
  let ky = y + 16 + haH(s);
  z.flaeche(ix, ky, ib, krH(s), WEISS, RAND);
  titel(z, 'Kräfteübersicht', ix + 8, ky + 17);
  if (l.kraefte) z.text(`Stand ${taktisch(l.kraefte.zeit)}`, ix + ib - 8, ky + 16, 7.5, { anker: 'r', farbe: TEXTGRAU });
  ky += kopf;
  if (!einheiten) z.text('keine Kräfteübersicht übernommen', ix + 8, ky + 12, 9, { farbe: TEXTGRAU });
  for (const g of gruppen) {
    z.flaeche(ix + 6, ky, ib - 12, 15 * s, GRAU);
    z.text(g.name, ix + 10, ky + 11 * s, 9.5 * s, { fett: true });
    const su = summe(g.e);
    if (su) z.staerke(su, ix + ib - 10, ky + 11 * s, 9.5 * s, { fett: true, anker: 'r' });
    ky += 17 * s;
    for (const e of g.e) {
      const t = zeichen(e.z);
      if (t) {
        const m = Math.min((24 * s) / (t.b[2] - t.b[0]), (17 * s) / (t.b[3] - t.b[1]));
        z.zeichen(t, ix + 10 + 12 * s - ((t.b[2] - t.b[0]) * m) / 2, ky + 10.5 * s - ((t.b[3] - t.b[1]) * m) / 2, m);
      }
      const zeit = kurzeZeit(e[g.zeit], new Date(l.geaendert));
      const sx = ix + ib - 10 - 44 * s;
      z.text(zeit, ix + ib - 10, ky + 14 * s, 9 * s, { anker: 'r' });
      const st = summe([e]);
      if (st) z.staerke(st, sx, ky + 14 * s, 9 * s, { anker: 'r' });
      const nx = ix + 10 + 29 * s;
      const platzN = sx - nx - (st ? z.breite(st.vorn + st.gesamt, 9 * s) : 0) - 4;
      z.text(z.kurz(einheitName(e), platzN, 9 * s), nx, ky + 14 * s, 9 * s);
      ky += 22 * s;
      z.linie(ix + 6, ky - 1 * s, ix + ib - 6, ky - 1 * s, 0.3, RAND);
    }
    ky += 5 * s;
  }
}

/** Kurzfassungen der Schadenkonten. Reicht der Platz nicht, werden sie verkleinert; was dann noch übersteht, steht nur auf den A4-Blättern. */
function rechts(z: Zeichner, l: Lage, x: number, y: number, b: number, h: number): void {
  z.flaeche(x, y, b, h, GRAU);
  const konten = [...l.konten].sort((a, c) => nachNummer(a.konto, c.konto)).map((k) => ({ ...kontoInhalt(k.konto), gesetzt: !!k.pos }));
  const [erstes, letztes] = [konten[0]?.nr, konten.at(-1)?.nr];
  titel(z, `Schadenskonten${erstes ? ` ${erstes}${letztes && letztes !== erstes ? ` – ${letztes}` : ''}` : ''}`, x + 8, y + 18);
  if (!konten.length) {
    z.text('keine Schadenkonten übernommen', x + 8, y + 34, 9, { farbe: TEXTGRAU });
    return;
  }
  const [ix, ib] = [x + 8, b - 16];
  /** zeichnet (oder misst nur) ein Konto und liefert die Höhe */
  const konto = (k: (typeof konten)[number], ky: number, s: number, malen: boolean): number => {
    const g = 9 * s;
    const zeile = 11.5 * s;
    const innen = ib - 12 * s;
    let ty = ky + 6 * s;
    const teile: (() => void)[] = [];
    const kopfT = z.umbruch(k.ort, innen - 34 * s, 11 * s, true, 2);
    const zus = k.zusatz ? z.umbruch(k.zusatz, innen - 34 * s, g, false, 1) : [];
    teile.push(() => z.nummer(k.nr, ix + 6 * s + 14 * s, ky + 20 * s, 13 * s, ROT, WEISS));
    let oy = ky + 16 * s;
    for (const t of kopfT) {
      const yy = oy;
      teile.push(() => z.text(t, ix + 40 * s, yy, 11 * s, { fett: true }));
      oy += 12.5 * s;
    }
    for (const t of zus) {
      const yy = oy;
      teile.push(() => z.text(t, ix + 40 * s, yy, g));
      oy += zeile;
    }
    ty = Math.max(ky + 38 * s, oy - 4 * s);
    // die Spalte ist schmal: Name der Führungskraft notfalls auf zwei Zeilen statt gekürzt
    const zeilen = [...z.umbruch(`Führungskraft ${k.el || 'offen'}`, innen, g, false, 2), k.fm ? `Fm ${k.fm}` : ''].filter(Boolean);
    for (const t of zeilen) {
      ty += zeile;
      const yy = ty;
      teile.push(() => z.text(z.kurz(t, innen, g), ix + 6 * s, yy, g));
    }
    ty += 2 * s;
    for (const e of k.schaeden.slice(0, 5)) {
      const t = zeichen(e.z);
      ty += 16 * s;
      const yy = ty;
      teile.push(() => {
        if (t) {
          const m = Math.min((20 * s) / (t.b[2] - t.b[0]), (14 * s) / (t.b[3] - t.b[1]));
          z.zeichen(t, ix + 6 * s + 10 * s - ((t.b[2] - t.b[0]) * m) / 2, yy - 3 * s - ((t.b[3] - t.b[1]) * m) / 2, m);
        }
        const n = e.n ? `${e.n} ` : '';
        z.text(n, ix + 30 * s, yy, g, { fett: true });
        const nb = n ? z.breite(`${n}i`, g, true) - z.breite('i', g, true) : 0;
        z.text(z.kurz(e.t, innen - 24 * s - nb, g), ix + 30 * s + nb, yy, g);
      });
    }
    if (k.schaeden.length > 5) {
      ty += zeile;
      const yy = ty;
      teile.push(() => z.text(`und ${k.schaeden.length - 5} weitere`, ix + 30 * s, yy, g, { farbe: TEXTGRAU }));
    }
    ty += 18 * s;
    const yk = ty;
    teile.push(() => {
      let kx = ix + 6 * s;
      if (!k.kraefte.length && !k.staerke) return z.text('noch keine Kräfte', kx, yk - 2 * s, g, { fett: true });
      const bs = k.staerke ? z.breite(k.staerke.vorn + k.staerke.gesamt, g) + 6 * s : 0;
      for (const [i, id] of k.kraefte.entries()) {
        const t = zeichen(id);
        const m = t ? Math.min((26 * s) / (t.b[2] - t.b[0]), (18 * s) / (t.b[3] - t.b[1])) : 0;
        const w = t ? (t.b[2] - t.b[0]) * m : 0;
        if (kx + w > ix + innen - bs - 12 * s) {
          z.text(`+${k.kraefte.length - i}`, kx, yk, g);
          kx += 14 * s;
          break;
        }
        if (t) z.zeichen(t, kx, yk - 3 * s - ((t.b[3] - t.b[1]) * m) / 2, m);
        kx += w + 4 * s;
      }
      if (k.staerke) z.staerke(k.staerke, kx + 2 * s, yk, g);
    });
    const hoehe = ty + 7 * s - ky;
    if (malen) {
      z.flaeche(ix, ky, ib, hoehe, WEISS, RAND);
      for (const t of teile) t();
    }
    return hoehe;
  };
  const oben = y + 26;
  const platz = y + h - 8 - oben;
  const s = einpassen((m) => konten.reduce((sum, k) => sum + konto(k, 0, m, false) + 6 * m, 0), platz, 0.55);
  let ky = oben;
  for (const [i, k] of konten.entries()) {
    const hk = konto(k, ky, s, false);
    const rest = konten.length - i;
    if (ky + hk > oben + platz - (rest > 1 ? 12 : 0)) {
      z.text(`${rest} weitere auf den folgenden Blättern`, ix, oben + platz - 1, 8.5, { fett: true });
      break;
    }
    konto(k, ky, s, true);
    ky += hk + 6 * s;
  }
}

function unten(z: Zeichner, l: Lage, x: number, y: number, b: number, h: number, luecke: number): void {
  const nutz = b - 2 * luecke;
  const [bm, bt] = [(nutz * 1.75) / 4, nutz / 4];
  const bl = nutz - bm - bt;
  // Memo
  z.flaeche(x, y, bm, h, GELB);
  titel(z, 'Memo', x + 8, y + 16);
  const memos = [...l.memos].sort((a, c) => nachNummer(a.memo, c.memo)).map((m) => m.memo);
  if (!memos.length) z.text('keine Memos übernommen', x + 8, y + 32, 9);
  else {
    const spalten = memos.length <= 3 ? 3 : memos.length <= 8 ? 4 : 6;
    const maxReihen = memos.length <= 4 ? 1 : 2;
    const sichtbar = memos.slice(-spalten * maxReihen);
    const reihen = Math.ceil(sichtbar.length / spalten);
    const mb = (bm - 16 - (spalten - 1) * 6) / spalten;
    const mh = (h - 30 - (reihen - 1) * 5) / reihen;
    if (memos.length > sichtbar.length) z.text(`${memos.length - sichtbar.length} ältere nicht gezeigt`, x + bm - 8, y + 15, 8, { anker: 'r' });
    sichtbar.forEach((m, i) => {
      const mx = x + 8 + (i % spalten) * (mb + 6);
      const my = y + 23 + Math.floor(i / spalten) * (mh + 5);
      z.flaeche(mx, my, mb, mh, WEISS, farbe('#a39b1f'));
      z.nummer(m.nr.trim(), mx + 13, my + 12, 8, GELB, SCHWARZ);
      z.text(z.kurz(m.betreff.trim() || 'ohne Betreff', mb - 30, 9.5, true), mx + 25, my + 15, 9.5, { fett: true });
      const zeilen = Math.max(0, Math.floor((mh - 24) / 10));
      if (zeilen) z.umbruch(m.inhalt, mb - 12, 8.5, false, zeilen).forEach((t, j) => z.text(t, mx + 6, my + 31 + j * 10, 8.5));
    });
  }
  // Wichtig / Termine
  const tx = x + bm + luecke;
  z.flaeche(tx, y, bt, h, GELB);
  titel(z, 'Wichtig / Termine', tx + 8, y + 16);
  const termine = l.termine.filter((t) => t.t.trim() || t.zeit.trim());
  const messen = (s: number): number => termine.reduce((sum, t) => sum + z.umbruch(t.t, bt - 16 - (t.zeit ? z.breite(`${t.zeit} i`, 9.5 * s, true) : 0), 9.5 * s).length * 12 * s, 0);
  const st = einpassen(messen, h - 28, 0.6);
  let ty = y + 20;
  for (const t of termine) {
    const bz = t.zeit ? z.breite(`${t.zeit} i`, 9.5 * st, true) : 0;
    if (t.zeit) z.text(t.zeit, tx + 8, ty + 12 * st, 9.5 * st, { fett: true });
    for (const zeile of z.umbruch(t.t, bt - 16 - bz, 9.5 * st)) {
      ty += 12 * st;
      if (ty < y + h - 2) z.text(zeile, tx + 8 + bz, ty, 9.5 * st);
    }
  }
  // Legende
  const lx = tx + bt + luecke;
  z.flaeche(lx, y, bl, h, GRAU);
  titel(z, 'Legende', lx + 8, y + 16);
  const eintraege = legende(l);
  const breiteVon = (e: (typeof eintraege)[number], s: number): number => 24 * s + Math.min(z.breite(e.text, 9 * s), bl - 16 - 24 * s) + 12 * s;
  const verteilen = (s: number, malen: boolean): number => {
    let [ex, ey] = [lx + 8, y + 24];
    for (const e of eintraege) {
      const w = breiteVon(e, s);
      if (ex > lx + 8 && ex + w - 12 * s > lx + bl - 8) {
        ex = lx + 8;
        ey += 19 * s;
      }
      if (malen && ey + 17 * s <= y + h) {
        const my = ey + 8.5 * s;
        if (e.art === 'nummer') z.kreis(ex + 10 * s, my, 6 * s, ROT);
        else if (e.art === 'raum') z.zug([[ex, my], [ex + 20 * s, my]], { zu: false, linie: BLAU, staerke: 2.4 * s, muster: true });
        else if (e.art === 'linie') z.zug([[ex, my], [ex + 20 * s, my]], { zu: false, linie: farbe(e.farbe), staerke: 2.4 * s, muster: e.strich });
        else if (e.art === 'flaeche') z.zug([[ex + 2 * s, my - 5 * s], [ex + 18 * s, my - 5 * s], [ex + 18 * s, my + 5 * s], [ex + 2 * s, my + 5 * s]], { zu: true, linie: farbe(e.farbe), staerke: 1.4 * s, fuellung: farbe(e.farbe), deckung: 0.15, muster: e.strich });
        else if (e.art === 'zeichen') {
          const t = zeichen(e.z);
          if (t) {
            const m = Math.min((21 * s) / (t.b[2] - t.b[0]), (15 * s) / (t.b[3] - t.b[1]));
            z.zeichen(t, ex + 10 * s - ((t.b[2] - t.b[0]) * m) / 2, my - ((t.b[3] - t.b[1]) * m) / 2, m);
          }
        }
        z.text(z.kurz(e.text, bl - 16 - 24 * s, 9 * s), ex + 24 * s, my + 3.2 * s, 9 * s);
      }
      ex += w;
    }
    return ey + 19 * s - y;
  };
  if (!eintraege.length) z.text('keine Einträge auf der Folie', lx + 8, y + 32, 9, { farbe: TEXTGRAU });
  verteilen(einpassen((s) => verteilen(s, false), h - 2, 0.55), true);
}

async function karte(doc: PDFDocument, z: Zeichner, l: Lage, x: number, y: number, b: number, h: number, fenster: { b: number; h: number }, folie: boolean): Promise<number> {
  const kopf = 24;
  z.flaeche(x, y, b, h, farbe('#ebeef0'));
  z.text('Detailkarte mit Folie', x + 10, y + 17, 14, { fett: true, farbe: BLAU });
  const [kx, ky, kb, kh] = [x, y + kopf, b, h - kopf];
  // Ausschnitt: alles, was am Bildschirm zu sehen ist, ergänzt auf das Seitenverhältnis der PDF
  const pb = Math.max(fenster.b, (fenster.h * kb) / kh);
  const ph = (pb * kh) / kb;
  const f = kb / pb;
  const { m, zoom } = l.ansicht;
  const bild = await kartenbild(l.hintergrund, m, zoom, pb, ph);
  const jpg = await doc.embedJpg(bild.jpeg);
  z.page.drawImage(jpg, { x: kx, y: SEITE.h - ky - kh, width: kb, height: kh });
  const [cx, cy] = nachPixel(m, zoom);
  const ort = (p: Punkt): [number, number] => {
    const [px, py] = nachPixel(p, zoom);
    return [kx + kb / 2 + (px - cx) * f, ky + kh / 2 + (py - cy) * f];
  };
  const schild = (t: string, sx: number, sy: number, grund: Farbe, schrift: Farbe, rand: Farbe, g = 13 * f): void => {
    const w = z.breite(t, g, true) + 10 * f;
    z.flaeche(sx - w / 2, sy - g * 0.75, w, g * 1.5, grund, rand, 0.8 * f);
    z.text(t, sx, sy + g * 0.35, g, { fett: true, farbe: schrift, anker: 'm' });
  };

  z.ausschnitt(kx, ky, kb, kh, () => {
    if (!folie) return;
    const reihe = ['raum', 'flaeche', 'kreis', 'linie', 'zeichen', 'text'];
    for (const o of [...l.objekte].sort((a, c) => reihe.indexOf(a.art) - reihe.indexOf(c.art))) {
      const p = o.p.map(ort);
      const p0 = p[0];
      if (!p0) continue;
      const fa = farbe(o.farbe);
      if (o.art === 'raum' || o.art === 'flaeche') {
        z.zug(p, { zu: true, linie: fa, staerke: 4 * f, muster: !!o.strich, fuellung: fa, deckung: o.art === 'raum' ? 0.05 : 0.15 });
        if (o.t.trim()) {
          if (o.art === 'raum') {
            const [ox, oy] = [...p].sort((a, c) => a[1] - c[1])[0] ?? p0;
            schild(o.t.trim(), ox, oy, fa, WEISS, fa);
          } else schild(o.t.trim(), ...ort(mitte(o.p)), WEISS, fa, fa);
        }
      } else if (o.art === 'kreis') {
        const r = ((o.r ?? 1) / meterJePixel((o.p[0] as Punkt)[0], zoom)) * f;
        const rund = Array.from({ length: 72 }, (_, i): [number, number] => [p0[0] + r * Math.cos((i * Math.PI) / 36), p0[1] + r * Math.sin((i * Math.PI) / 36)]);
        z.zug(rund, { zu: true, linie: fa, staerke: 4 * f, muster: !!o.strich, fuellung: fa, deckung: 0.15 });
        if (o.t.trim()) schild(o.t.trim(), p0[0], p0[1], WEISS, fa, fa);
      } else if (o.art === 'linie') {
        z.zug(p, { zu: false, linie: fa, staerke: 4 * f, muster: !!o.strich });
        const [a, e] = [p.at(-2), p.at(-1)];
        if (o.pfeil && a && e) {
          const w = Math.atan2(e[1] - a[1], e[0] - a[0]);
          const ecke = (dx: number, dy: number): [number, number] => [e[0] + (dx * Math.cos(w) - dy * Math.sin(w)) * f, e[1] + (dx * Math.sin(w) + dy * Math.cos(w)) * f];
          z.zug([ecke(1, 0), ecke(-18, -9), ecke(-18, 9)], { zu: true, linie: fa, staerke: 0.2, fuellung: fa });
        }
        if (o.t.trim()) {
          const [sx, sy] = p[Math.floor((p.length - 1) / 2)] ?? p0;
          schild(o.t.trim(), sx, sy, WEISS, fa, fa);
        }
      } else if (o.art === 'zeichen') {
        const t = zeichen(o.z ?? '');
        const mm = (o.g / 256) * f;
        if (t) z.zeichen(t, p0[0], p0[1], mm, 128, 128, o.dreh ?? 0);
        if (o.t.trim()) o.t.trim().split(/\r?\n/).forEach((zeile, i) => schild(zeile, p0[0], p0[1] + (Math.max(t?.b[3] ?? 160, 160) - 128) * mm + (11 + i * 17) * f, WEISS, SCHWARZ, TEXTGRAU, 12 * f));
      } else {
        const g = o.g * f;
        o.t.split(/\r?\n/).forEach((zeile, i, alle) => {
          const ty = p0[1] + (i - (alle.length - 1) / 2) * g * 1.2 + g * 0.35;
          const w = z.breite(zeile, g, true);
          z.page.drawRectangle({ x: p0[0] - w / 2 - 2 * f, y: SEITE.h - ty - g * 0.25, width: w + 4 * f, height: g * 1.15, color: WEISS, opacity: 0.75 });
          z.text(zeile, p0[0], ty, g, { fett: true, farbe: fa, anker: 'm' });
        });
      }
    }
    for (const k of l.konten) if (k.pos) z.nummer(k.konto.nr.trim(), ...ort(k.pos), 19 * f, ROT, WEISS);
  });

  // Passkreuze, Nordpfeil, Maßstab, Quelle
  for (const k of passkreuze(m, zoom, pb, ph)) {
    const [px, py] = ort(k.p);
    z.linie(px - 8, py, px + 8, py, 1.8);
    z.linie(px, py - 8, px, py + 8, 1.8);
    const w = z.breite(k.text, 8);
    const tx = k.links ? px + 11 : px - 11 - w;
    z.page.drawRectangle({ x: tx - 2, y: SEITE.h - py - 5, width: w + 4, height: 10, color: WEISS, opacity: 0.85 });
    z.text(k.text, tx, py + 2.8, 8);
  }
  const [nx, ny] = [kx + kb - 26, ky + 62];
  z.kreis(nx, ny, 15, WEISS, SCHWARZ, 0.8);
  z.zug([[nx, ny - 12], [nx + 5, ny + 7], [nx, ny + 3.5], [nx - 5, ny + 7]], { zu: true, linie: SCHWARZ, staerke: 0.2, fuellung: SCHWARZ });
  z.text('N', nx, ny - 18, 11, { fett: true, anker: 'm' });
  const ms = massstab(m[0], zoom, 100 / f);
  const mb = ms.px * f;
  z.flaeche(kx, ky + kh - 15, mb + z.breite(ms.text, 8) + 18, 15, WEISS);
  z.zug([[kx + 6, ky + kh - 9], [kx + 6, ky + kh - 5], [kx + 6 + mb, ky + kh - 5], [kx + 6 + mb, ky + kh - 9]], { zu: false, linie: SCHWARZ, staerke: 1.2 });
  z.text(ms.text, kx + mb + 11, ky + kh - 5, 8);
  const quelle = QUELLEN[l.hintergrund].text;
  const qb = z.breite(quelle, 7.5) + 8;
  z.flaeche(kx + kb - qb, ky + kh - 12, qb, 12, WEISS);
  z.text(quelle, kx + kb - 4, ky + kh - 3.5, 7.5, { anker: 'r' });
  z.flaeche(x, y, b, h, undefined, BLAU, 1.4);
  return bild.fehlend;
}

export interface PdfErgebnis {
  bytes: Uint8Array;
  seiten: number;
  /** Kacheln des Kartenbilds, die sich nicht laden ließen */
  fehlend: number;
}

/** `fenster`: Größe der Karte am Bildschirm in Pixeln; `folie`: Folie eingeblendet */
export async function pdfErzeugen(l: Lage, fenster: { b: number; h: number }, folie: boolean, jetzt = new Date()): Promise<PdfErgebnis> {
  const doc = await PDFDocument.create();
  const [n, b] = await Promise.all([doc.embedFont(StandardFonts.Helvetica), doc.embedFont(StandardFonts.HelveticaBold)]);
  const z = new Zeichner(doc.addPage([SEITE.b, SEITE.h]), n, b);
  const R = 20;
  z.flaeche(R, R, SEITE.b - 2 * R, SEITE.h - 2 * R - 10, WEISS, SCHWARZ, 3);
  const L = 10;
  const [x, y, br, ho] = [R + L, R + L, SEITE.b - 2 * (R + L), SEITE.h - 2 * (R + L) - 10];
  const [kopfH, untenH] = [44, 112];
  leiste(z, l, x, y, br, kopfH);
  const my = y + kopfH + L;
  const mh = ho - kopfH - untenH - 2 * L;
  const [lb, rb] = [248, 216];
  links(z, l, x, my, lb, mh);
  rechts(z, l, x + br - rb, my, rb, mh);
  unten(z, l, x, y + ho - untenH, br, untenH, L);
  const fehlend = await karte(doc, z, l, x + lb + L, my, br - lb - rb - 2 * L, mh, fenster, folie);
  z.text(`Lagekarte, Stand ${taktisch(l.geaendert)}, ausgegeben ${taktisch(jetzt)}`, R, SEITE.h - R - 1, 7.5, { farbe: TEXTGRAU });
  const konten = [...l.konten].sort((a, c) => nachNummer(a.konto, c.konto));
  z.text(`Blatt 1 von ${konten.length + 1}`, SEITE.b - R, SEITE.h - R - 1, 7.5, { farbe: TEXTGRAU, anker: 'r' });
  if (l.uebung) z.page.drawText('ÜBUNG', { x: SEITE.b / 2 - 235, y: SEITE.h / 2 - 120, size: 170, font: b, color: farbe('#ff0000'), opacity: 0.13, rotate: degrees(20) });

  for (const [i, k] of konten.entries()) {
    const seite = doc.addPage([A4.b, A4.h]);
    const png = await doc.embedPng(await blattPng(k.konto));
    seite.drawImage(png, { x: 0, y: 0, width: A4.b, height: A4.h });
    const t = `Anlage zur Lagekarte, Stand ${taktisch(l.geaendert)}, Blatt ${i + 2} von ${konten.length + 1}`;
    seite.drawText(t, { x: A4.b - 22 - n.widthOfTextAtSize(t, 7), y: 12, size: 7, font: n, color: TEXTGRAU });
    if (l.uebung) seite.drawText('ÜBUNG', { x: 130, y: 330, size: 110, font: b, color: farbe('#ff0000'), opacity: 0.13, rotate: degrees(35) });
  }

  doc.setTitle(`Lagekarte ${l.einsatz}`.trim());
  doc.setSubject(`Stand ${taktisch(l.geaendert)}`);
  doc.setCreator('TZ-App Lagekarte');
  doc.setProducer('TZ-App Lagekarte (pdf-lib)');
  doc.setCreationDate(jetzt);
  doc.setModificationDate(jetzt);
  await datenEinbetten(doc, dateiInhalt([l], jetzt), jetzt, PDF_DATEN);
  return { bytes: await doc.save(), seiten: konten.length + 1, fehlend };
}

/** z. B. „Lagekarte_Hochwasser_160815DEZ26.pdf“ */
export function dateiName(l: Lage, endung: string): string {
  const einsatz = l.einsatz.trim() ? `_${l.einsatz.trim().slice(0, 40)}` : '';
  return `Lagekarte${einsatz}_${taktisch(l.geaendert)}`.replace(/[^\p{L}\p{N}_.-]+/gu, '-') + endung;
}
