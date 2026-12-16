// Datenmodell der Lagekarte und Normalisierung gespeicherter bzw. eingelesener Daten.

import { normalisieren as kontoNormalisieren, type Schadenkonto } from './quellen/konto';
import { normalisieren as memoNormalisieren, type Memo } from './quellen/memo';
import { normalisieren as kraefteNormalisieren, type Einheit } from './quellen/kraefte';
import { normalisieren as harkeNormalisieren, type Stelle } from './quellen/harke';

export type Punkt = [lat: number, lng: number];

/** raum = Einsatzraum (gestrichelte blaue Fläche mit Beschriftung) */
export type ObjektArt = 'zeichen' | 'linie' | 'flaeche' | 'raum' | 'kreis' | 'text';
export const OBJEKT_NAME: Readonly<Record<ObjektArt, string>> = {
  zeichen: 'Taktisches Zeichen',
  linie: 'Linie',
  flaeche: 'Fläche',
  raum: 'Einsatzraum',
  kreis: 'Kreis',
  text: 'Text',
};

export interface Objekt {
  id: string;
  art: ObjektArt;
  /** zeichen, kreis, text: ein Punkt; linie ab 2, flaeche und raum ab 3 Punkte */
  p: Punkt[];
  /** Beschriftung */
  t: string;
  /** Farbe #RRGGBB (nicht bei zeichen) */
  farbe: string;
  /** Größe in Pixeln: Kantenlänge der Zeichenfläche bzw. Schriftgröße */
  g: number;
  /** nur zeichen */
  z?: string;
  dreh?: number;
  /** nur linie, flaeche, kreis */
  strich?: boolean;
  /** nur linie */
  pfeil?: boolean;
  /** nur kreis: Radius in m */
  r?: number;
}

export interface KontoAufKarte {
  konto: Schadenkonto;
  /** Lage des Nummernmarkers; null = noch nicht platziert */
  pos: Punkt | null;
  /** zuletzt übernommen (ISO) */
  eingang: string;
}

export interface MemoEintrag {
  memo: Memo;
  eingang: string;
}

export interface KraefteStand {
  einsatz: string;
  /** Nummer des festgeschriebenen Standes, leer beim Arbeitsstand */
  nr: string;
  zeit: string;
  einheiten: Einheit[];
  eingang: string;
}

export interface HarkeStand {
  einsatz: string;
  nr: string;
  zeit: string;
  stellen: Stelle[];
  eingang: string;
}

export interface Wetter {
  quelle: 'internet' | 'hand';
  /** Anzeige in der blauen Leiste, z. B. „4 °C, Regen, Wind SW 6 Bft“ */
  text: string;
  /** Messzeit bzw. Zeit der Eingabe (ISO) */
  zeit: string;
  /** Messstelle mit Entfernung */
  ort: string;
}

export interface Termin {
  id: string;
  /** frei, z. B. „0900“; leer = wichtiger Hinweis ohne Uhrzeit */
  zeit: string;
  t: string;
}

export type Hintergrund = 'osm' | 'basemap';

export interface Ansicht {
  m: Punkt;
  zoom: number;
}

export interface Lage {
  id: string;
  einsatz: string;
  uebung: boolean;
  hintergrund: Hintergrund;
  ansicht: Ansicht;
  objekte: Objekt[];
  konten: KontoAufKarte[];
  memos: MemoEintrag[];
  kraefte: KraefteStand | null;
  harke: HarkeStand | null;
  wetter: Wetter | null;
  termine: Termin[];
  erstellt: string;
  /** letzte inhaltliche Änderung = „Stand (DTG)“ */
  geaendert: string;
  /** aus einer PDF oder Datei eingelesen */
  eingelesen?: boolean;
}

/** Lehrte, Ortsmitte */
export const START: Ansicht = { m: [52.3727, 9.9769], zoom: 14 };
export const FARBEN = ['#D00000', '#003399', '#13A538', '#DF6711', '#000000'] as const;
export const BLAU = '#003399';

export const neueId = (): string => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 12) : Math.random().toString(36).slice(2, 14));

export function leereLage(jetzt = new Date().toISOString()): Lage {
  return {
    id: neueId(), einsatz: '', uebung: false, hintergrund: 'osm', ansicht: { m: [...START.m], zoom: START.zoom }, objekte: [], konten: [], memos: [],
    kraefte: null, harke: null, wetter: null, termine: [], erstellt: jetzt, geaendert: jetzt,
  };
}

const str = (v: unknown): string => (v == null ? '' : String(v));
const zeit = (v: unknown): string => (Number.isNaN(new Date(str(v)).getTime()) ? '' : str(v));
const objekt = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const liste = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(objekt) : []);
const zahl = (v: unknown, min: number, max: number, sonst: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : sonst);

export function alsPunkt(v: unknown): Punkt | null {
  if (!Array.isArray(v) || typeof v[0] !== 'number' || typeof v[1] !== 'number' || !Number.isFinite(v[0]) || !Number.isFinite(v[1])) return null;
  return Math.abs(v[0]) <= 85 && Math.abs(v[1]) <= 180 ? [v[0], v[1]] : null;
}

const MINDESTENS: Readonly<Record<ObjektArt, number>> = { zeichen: 1, kreis: 1, text: 1, linie: 2, flaeche: 3, raum: 3 };

function alsObjekt(r: Record<string, unknown>): Objekt | null {
  const art = str(r.art) as ObjektArt;
  if (!Object.hasOwn(MINDESTENS, art)) return null;
  const p = (Array.isArray(r.p) ? r.p : []).map(alsPunkt).filter((x): x is Punkt => !!x);
  if (p.length < MINDESTENS[art]) return null;
  const o: Objekt = {
    id: str(r.id) || neueId(),
    art,
    p,
    t: str(r.t).slice(0, 500),
    farbe: /^#[0-9a-f]{6}$/i.test(str(r.farbe)) ? str(r.farbe) : BLAU,
    g: zahl(r.g, art === 'text' ? 10 : 24, art === 'text' ? 60 : 240, art === 'text' ? 18 : 72),
  };
  if (art === 'zeichen') {
    o.z = str(r.z);
    o.dreh = zahl(r.dreh, -360, 360, 0);
  }
  if (r.strich === true) o.strich = true;
  if (r.pfeil === true) o.pfeil = true;
  if (art === 'kreis') o.r = zahl(r.r, 1, 500000, 50);
  return o;
}

/** Bringt beliebige (z. B. eingelesene) Daten in die aktuelle Form. */
export function normalisieren(o: unknown): Lage | null {
  if (!objekt(o) || !o.id) return null;
  const jetzt = new Date().toISOString();
  const a = objekt(o.ansicht) ? o.ansicht : {};
  const w = objekt(o.wetter) && str(o.wetter.text) ? o.wetter : null;
  const kr = objekt(o.kraefte) ? o.kraefte : null;
  const ha = objekt(o.harke) ? o.harke : null;
  const l: Lage = {
    id: str(o.id),
    einsatz: str(o.einsatz),
    uebung: o.uebung === true,
    hintergrund: o.hintergrund === 'basemap' ? 'basemap' : 'osm',
    ansicht: { m: alsPunkt(a.m) ?? [...START.m], zoom: zahl(a.zoom, 3, 19, START.zoom) },
    objekte: liste(o.objekte).map(alsObjekt).filter((x): x is Objekt => !!x),
    konten: liste(o.konten).flatMap((e) => {
      const konto = kontoNormalisieren(e.konto);
      return konto?.id ? [{ konto, pos: alsPunkt(e.pos), eingang: zeit(e.eingang) || jetzt }] : [];
    }),
    memos: liste(o.memos).flatMap((e) => {
      const memo = memoNormalisieren(e.memo);
      return memo ? [{ memo, eingang: zeit(e.eingang) || jetzt }] : [];
    }),
    kraefte: kr ? { einsatz: str(kr.einsatz), nr: str(kr.nr), zeit: zeit(kr.zeit), einheiten: kraefteNormalisieren({ id: 'x', einheiten: kr.einheiten })?.einheiten ?? [], eingang: zeit(kr.eingang) || jetzt } : null,
    harke: ha ? { einsatz: str(ha.einsatz), nr: str(ha.nr), zeit: zeit(ha.zeit), stellen: harkeNormalisieren({ id: 'x', stellen: ha.stellen })?.stellen ?? [], eingang: zeit(ha.eingang) || jetzt } : null,
    wetter: w ? { quelle: w.quelle === 'hand' ? 'hand' : 'internet', text: str(w.text).slice(0, 120), zeit: zeit(w.zeit), ort: str(w.ort) } : null,
    termine: liste(o.termine).map((t) => ({ id: str(t.id) || neueId(), zeit: str(t.zeit).slice(0, 20), t: str(t.t) })),
    erstellt: zeit(o.erstellt) || jetzt,
    geaendert: zeit(o.geaendert) || jetzt,
  };
  if (o.eingelesen === true) l.eingelesen = true;
  return l;
}

export const hatInhalt = (l: Lage): boolean =>
  !!(l.einsatz.trim() || l.objekte.length || l.konten.length || l.memos.length || l.kraefte || l.harke || l.termine.length);
