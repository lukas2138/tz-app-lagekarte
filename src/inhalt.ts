// Was in den Kästen der Lagekarte steht – gemeinsam für Bildschirm (tafel.ts) und PDF (pdf.ts).

import { staerkeTeile, type StaerkeTeile } from './blatt';
import type { Schadenkonto } from './quellen/konto';
import type { Einheit, Spalte } from './quellen/kraefte';
import type { Lage } from './typen';
import { zeichenName } from './zeichen';
import { datumTaktisch, uhrzeit } from './zeit';

/** Reihenfolge in der Lagekarte: was vor Ort ist, steht oben */
export const GRUPPEN: readonly { sp: Spalte; name: string; zeit: 'za' | 'zm' | 'ze' }[] = [
  { sp: 'e', name: 'Einsatzstelle', zeit: 'ze' },
  { sp: 'm', name: 'Auf dem Marsch', zeit: 'zm' },
  { sp: 'a', name: 'Angefordert', zeit: 'za' },
];

type MitStaerke = { st: [string, string, string] };

/** Summe von Stärken; null, wenn nirgends eine eingetragen ist */
export function summe(liste: readonly MitStaerke[]): StaerkeTeile | null {
  const mit = liste.filter((e) => e.st.some((v) => v.trim()));
  if (!mit.length) return null;
  return staerkeTeile([0, 1, 2].map((i) => String(mit.reduce((s, e) => s + (Number(e.st[i]) || 0), 0))) as [string, string, string]);
}

export const einheitenIn = (l: Lage, sp: Spalte): Einheit[] => l.kraefte?.einheiten.filter((e) => e.spalte === sp) ?? [];
/** „Stärke an der Einsatzstelle“ in der blauen Leiste */
export const staerkeVorOrt = (l: Lage): StaerkeTeile | null => summe(einheitenIn(l, 'e'));
export const einheitName = (e: { name: string; z: string }): string => e.name.trim() || (e.z ? zeichenName(e.z) : 'ohne Namen');

/** Uhrzeit, an anderen Tagen mit Datum davor */
export function kurzeZeit(iso: string, bezug = new Date()): string {
  if (!iso) return '';
  const heute = datumTaktisch(iso) === datumTaktisch(bezug);
  return heute ? uhrzeit(iso) : `${datumTaktisch(iso).slice(0, 5)} ${uhrzeit(iso)}`;
}

export interface KontoInhalt {
  nr: string;
  /** erste Zeile der Schadenstelle */
  ort: string;
  /** weitere Zeilen */
  zusatz: string;
  el: string;
  fm: string;
  schaeden: { z: string; n: string; t: string }[];
  kraefte: string[];
  staerke: StaerkeTeile | null;
}

export function kontoInhalt(k: Schadenkonto): KontoInhalt {
  const [ort = '', ...rest] = k.st.split(/\r?\n/).map((z) => z.trim());
  return {
    nr: k.nr.trim(),
    ort: ort || 'Schadenstelle offen',
    zusatz: rest.filter(Boolean).join(', '),
    el: k.el.trim(),
    fm: k.fm.trim(),
    schaeden: k.s.map((e) => ({ z: e.z, n: e.n.trim(), t: e.t.trim() || (e.z ? zeichenName(e.z) : '') })),
    kraefte: k.k.map((e) => e.z).filter(Boolean),
    staerke: summe(k.k),
  };
}

export const nachNummer = (a: { nr: string }, b: { nr: string }): number => a.nr.localeCompare(b.nr, 'de', { numeric: true });

export type LegendenEintrag = { art: 'nummer'; text: string } | { art: 'raum'; text: string } | { art: 'zeichen'; z: string; text: string } | { art: 'linie'; farbe: string; strich: boolean; text: string } | { art: 'flaeche'; farbe: string; strich: boolean; text: string };

/** Legende aus dem, was auf der Folie liegt: Schadenstellen, Einsatzraum, beschriftete Linien und Flächen, verwendete Zeichen */
export function legende(l: Lage): LegendenEintrag[] {
  const aus: LegendenEintrag[] = [];
  if (l.konten.some((k) => k.pos)) aus.push({ art: 'nummer', text: 'Schadenstelle' });
  if (l.objekte.some((o) => o.art === 'raum')) aus.push({ art: 'raum', text: 'Einsatzraum' });
  const gesehen = new Set<string>();
  for (const o of l.objekte) {
    if (o.art === 'zeichen' && o.z && !gesehen.has(o.z)) {
      gesehen.add(o.z);
      aus.push({ art: 'zeichen', z: o.z, text: zeichenName(o.z) });
    }
    if ((o.art === 'linie' || o.art === 'flaeche' || o.art === 'kreis') && o.t.trim()) {
      const s = `${o.art}|${o.farbe}|${o.t.trim()}`;
      if (gesehen.has(s)) continue;
      gesehen.add(s);
      aus.push({ art: o.art === 'linie' ? 'linie' : 'flaeche', farbe: o.farbe, strich: !!o.strich, text: o.t.trim() });
    }
  }
  return aus;
}
