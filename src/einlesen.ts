// Einlesen dessen, was die anderen TZ-Apps ausgeben: PDF mit eingebetteten Daten, Sicherungsdatei (JSON), Link und QR-Code.
// Dazu die eigenen PDFs und Dateien der Lagekarte.

import { inflateSync, strFromU8 } from 'fflate';
import { datenAuslesen } from './pdfdaten';
import type { QuelleApp } from './kopplung';
import { normalisieren as kontoLesen, type Schadenkonto } from './quellen/konto';
import { normalisieren as memoLesen, type Memo } from './quellen/memo';
import { normalisieren as kraefteLesen, standNormalisieren as kraefteStand } from './quellen/kraefte';
import { normalisieren as harkeLesen, standNormalisieren as harkeStand } from './quellen/harke';
import { normalisieren as lageLesen, type HarkeStand, type KraefteStand, type Lage } from './typen';

export type Fund =
  | { art: 'schadenkonten'; konten: Schadenkonto[] }
  | { art: 'memo'; memos: Memo[] }
  | { art: 'kraefteuebersicht'; kraefte: KraefteStand }
  | { art: 'fuehrungsharke'; harke: HarkeStand }
  | { art: 'lagekarte'; lagen: Lage[] };

export const DATEI_FORMAT = 'tz-lagekarte';
/** Name der in der PDF der Lagekarte eingebetteten Datei */
export const PDF_DATEN = 'tz-lagekarte.json';

/** In den PDFs eingebettete Dateien */
const DATEIEN = ['tz-schadenkonten.json', 'tz-memo.json', 'tz-kraefteuebersicht.json', 'tz-fuehrungsharke.json', PDF_DATEN] as const;

export function dateiInhalt(lagen: Lage[], zeitpunkt = new Date()): string {
  return JSON.stringify({ format: DATEI_FORMAT, version: 1, exportiert: zeitpunkt.toISOString(), lagen: lagen.map(({ eingelesen: _e, ...l }) => l) });
}

const objekt = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const liste = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const da = <T>(v: T | null): v is T => v !== null;
const juengste = <T extends { geaendert?: string; erstellt: string }>(l: T[]): T | undefined =>
  [...l].sort((a, b) => (b.geaendert ?? b.erstellt).localeCompare(a.geaendert ?? a.erstellt))[0];

/** Von mehreren Übersichten bzw. Harken gilt die zuletzt geänderte, davon der letzte festgeschriebene Stand, sonst der Arbeitsstand. */
function kraefteAus(roh: unknown): Fund {
  const u = juengste(liste(roh).map(kraefteLesen).filter(da));
  if (!u) throw new Error('Die Datei enthält keine Kräfteübersicht.');
  const s = u.staende.at(-1);
  const jetzt = new Date().toISOString();
  return { art: 'kraefteuebersicht', kraefte: { einsatz: s?.einsatz ?? u.einsatz, nr: s?.nr ?? '', zeit: s?.zeit || u.geaendert || u.erstellt, einheiten: s?.einheiten ?? u.einheiten, eingang: jetzt } };
}
function harkeAus(roh: unknown): Fund {
  const u = juengste(liste(roh).map(harkeLesen).filter(da));
  if (!u) throw new Error('Die Datei enthält keine Führungsharke.');
  const s = u.staende.at(-1);
  const jetzt = new Date().toISOString();
  return { art: 'fuehrungsharke', harke: { einsatz: s?.einsatz ?? u.einsatz, nr: s?.nr ?? '', zeit: s?.zeit || u.geaendert || u.erstellt, stellen: s?.stellen ?? u.stellen, eingang: jetzt } };
}

const UNBEKANNT = 'Keine Daten aus den TZ-Apps Schadenkonten, Memo, Kräfteübersicht, Führungsharke oder Lagekarte gefunden.';

function kontenFund(roh: unknown): Fund {
  const konten = liste(roh).map(kontoLesen).filter((k): k is Schadenkonto => !!k?.id);
  if (!konten.length) throw new Error('Die Datei enthält kein Schadenkonto.');
  return { art: 'schadenkonten', konten };
}

/** Inhalt einer Sicherungsdatei oder der in der PDF eingebetteten Datei */
export function ausText(text: string): Fund {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    throw new Error(UNBEKANNT);
  }
  if (!objekt(o)) throw new Error(UNBEKANNT);
  switch (o.format) {
    case 'tz-schadenkonten':
      return kontenFund(o.konten);
    case 'tz-memo': {
      const memos = liste(o.memos).map(memoLesen).filter(da);
      if (!memos.length) throw new Error('Die Datei enthält kein Memo.');
      return { art: 'memo', memos };
    }
    case 'tz-kraefteuebersicht':
      return kraefteAus(o.uebersichten);
    case 'tz-fuehrungsharke':
      return harkeAus(o.harken);
    case DATEI_FORMAT: {
      const lagen = liste(o.lagen).map(lageLesen).filter(da);
      if (!lagen.length) throw new Error('Die Datei enthält keine Lagekarte.');
      return { art: 'lagekarte', lagen };
    }
    default:
      throw new Error(UNBEKANNT);
  }
}

export const istPdf = (b: Uint8Array): boolean => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;

export async function ausBytes(bytes: Uint8Array): Promise<Fund> {
  if (!istPdf(bytes)) return ausText(new TextDecoder().decode(bytes));
  for (const name of DATEIEN) {
    const json = await datenAuslesen(bytes, name);
    if (json) return ausText(json);
  }
  throw new Error('Diese PDF enthält keine Daten. Nur unveränderte PDFs aus den TZ-Apps lassen sich einlesen; bei Schadenkonten geht es über „An Lagekarte übergeben“, die Sicherung oder den QR-Code.');
}

/** Übergabe aus einer bestimmten App: nur deren Daten annehmen */
export async function ausUebergabe(bytes: Uint8Array, quelle: QuelleApp): Promise<Fund> {
  const f = await ausBytes(bytes);
  if (f.art !== quelle) throw new Error('Die übergebenen Daten passen nicht zur sendenden App.');
  return f;
}

// ---------- Link und QR-Code ----------

function vonB64url(str: string): Uint8Array {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (z) => z.charCodeAt(0));
}
const entpacken = (str: string): unknown => JSON.parse(strFromU8(inflateSync(vonB64url(str)))) as unknown;

/** Zeitangaben der Kurzform: Minuten seit 1970 zur Basis 36 oder ISO */
function zeitLang(v: unknown): string {
  const t = v == null ? '' : String(v);
  return /^[0-9a-z]+$/.test(t) ? new Date(parseInt(t, 36) * 60000).toISOString() : t;
}

/** Kurzform aus Link bzw. QR-Code deuten. Welche App sie erzeugt hat, zeigen die Feldnamen. */
function deuten(o: unknown): Fund {
  if (!objekt(o) || o.v !== 1) throw new Error('Unbekanntes Datenformat');
  const jetzt = new Date().toISOString();
  // Kräfteübersicht: u, n, e, z, h, k = Listen (Schadenkonten haben k = Objekte)
  if (typeof o.u === 'string' && Array.isArray(o.k)) {
    const s = kraefteStand({
      ueb: o.u, nr: o.n, einsatz: o.e, zeit: zeitLang(o.z), h: o.h,
      einheiten: o.k.filter((w): w is unknown[] => Array.isArray(w)).map((w) => ({
        id: w[0], spalte: w[1], z: w[2], name: w[3], za: zeitLang(w[4]), zm: zeitLang(w[5]), ze: zeitLang(w[6]), st: w.slice(7, 10), herkunft: w[10], bemerkung: w[11],
      })),
    });
    if (s) return { art: 'kraefteuebersicht', kraefte: { einsatz: s.einsatz, nr: s.nr, zeit: s.zeit, einheiten: s.einheiten, eingang: jetzt } };
  }
  // Führungsharke: u, n, e, z, h, s = Listen
  if (typeof o.u === 'string' && Array.isArray(o.s)) {
    const roh = o.s.filter((w): w is unknown[] => Array.isArray(w));
    const s = harkeStand({
      harke: o.u, nr: o.n, einsatz: o.e, zeit: zeitLang(o.z), h: o.h,
      stellen: roh.map((w) => ({
        id: w[0], ueber: roh[Number(w[1]) - 1]?.[0], z: w[2], name: w[3], traeger: w[4], zusatz: String(w[5] ?? '').split(','), st: w.slice(6, 9), ruf: w[9], funk: w[10],
        kanal: w[11], hoch: w[12], runter: w[13], mobil: w[14], herkunft: w[15], bemerkung: w[16], betrieb: String(w[17] ?? '').split(','),
      })),
    });
    if (s) return { art: 'fuehrungsharke', harke: { einsatz: s.einsatz, nr: s.nr, zeit: s.zeit, stellen: s.stellen, eingang: jetzt } };
  }
  // Schadenkonten: mehrere (b) oder eines (id, nr, st …)
  if (Array.isArray(o.b)) return kontenFund(o.b);
  if (o.id && (Array.isArray(o.s) || Array.isArray(o.k))) return kontenFund([o]);
  // Memo: id, n, b = Betreff, vf, z, t, h, c
  const m = memoLesen({ id: o.id, nr: o.n, betreff: o.b, verfasser: o.vf, zeit: o.z, inhalt: o.t, h: o.h, erstellt: o.c });
  if (m) return { art: 'memo', memos: [m] };
  throw new Error('Unbekanntes Datenformat');
}

/** Sammelt QR-Codes; lange Memos, Übersichten und Harken bestehen aus mehreren Teilen. */
export class CodeSammler {
  private readonly teile = new Map<string, Map<number, string>>();

  /** `fund` fehlt, solange noch Teile fehlen */
  lesen(text: string): { fund?: Fund; vorhanden: number; n: number } {
    const t = text.trim();
    if (/TL[AB]\d[0-9A-Z]{40,}/.test(t)) throw new Error('Das ist ein Kopplungscode. Er wird unter „Geräte verbinden“ → „Ohne Internet koppeln“ eingelesen.');
    const ganz = /#[mskb]=([A-Za-z0-9_-]+)/.exec(t);
    if (ganz?.[1]) return { fund: deuten(entpacken(ganz[1])), vorhanden: 1, n: 1 };
    const q = /#q=([a-z0-9]+)\.(\d+)\.(\d+)\.([A-Za-z0-9_-]+)/.exec(t);
    if (!q?.[1] || !q[4]) throw new Error('Das ist kein Code aus den TZ-Apps Schadenkonten, Memo, Kräfteübersicht oder Führungsharke.');
    const n = Number(q[3]);
    if (n < 1 || n > 200) throw new Error('Der Code ist beschädigt.');
    const m = this.teile.get(q[1]) ?? new Map<number, string>();
    this.teile.set(q[1], m);
    m.set(Number(q[2]), q[4]);
    if (m.size < n) return { vorhanden: m.size, n };
    this.teile.delete(q[1]);
    return { fund: deuten(entpacken(Array.from({ length: n }, (_, i) => m.get(i + 1) ?? '').join(''))), vorhanden: n, n };
  }
}

/** Bezeichnung für Meldungen und Posteingang */
export function bezeichnung(f: Fund): string {
  switch (f.art) {
    case 'schadenkonten': {
      const k = f.konten[0];
      return f.konten.length === 1 && k ? `Schadenkonto${k.nr.trim() ? ` ${k.nr.trim()}` : ''}` : `${f.konten.length} Schadenkonten`;
    }
    case 'memo': {
      const m = f.memos[0];
      return f.memos.length === 1 && m ? `Memo${m.nr.trim() ? ` Nr. ${m.nr.trim()}` : ''}` : `${f.memos.length} Memos`;
    }
    case 'kraefteuebersicht':
      return `Kräfteübersicht${f.kraefte.nr ? ` Stand ${f.kraefte.nr}` : ' (Arbeitsstand)'}`;
    case 'fuehrungsharke':
      return `Führungsharke${f.harke.nr ? ` Stand ${f.harke.nr}` : ' (Arbeitsstand)'}`;
    case 'lagekarte':
      return f.lagen.length === 1 ? `Lagekarte${f.lagen[0]?.einsatz.trim() ? ` „${f.lagen[0].einsatz.trim()}“` : ''}` : `${f.lagen.length} Lagekarten`;
  }
}
