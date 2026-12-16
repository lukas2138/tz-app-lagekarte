// Verbindung zwischen geöffneten Lagekarte-Tabs und der Brücke (bruecke.html), nachgebildet nach tz-app-einsatztagebuch.
// BroadcastChannel erreicht alle Seiten derselben Adresse (Origin) im selben Browser.

import { type QuelleApp } from './kopplung';

export const KANAL = 'tz-lagekarte-uebergabe';

/** Nachricht (`art`) und Teil hinter „#“ je sendender App; die Schlüssel sind die Kennungen aus kopplung.ts */
export const NACHRICHT: Readonly<Record<string, QuelleApp>> = {
  'tz-memo': 'memo',
  'tz-kraefteuebersicht': 'kraefteuebersicht',
  'tz-fuehrungsharke': 'fuehrungsharke',
  'tz-schadenkonten': 'schadenkonten',
};

export interface TabInfo {
  tab: string;
  einsatz: string;
  /** Zeitpunkt (ms), zu dem der Tab zuletzt im Vordergrund war */
  aktiv: number;
  sichtbar: boolean;
}

export type KanalNachricht =
  | { art: 'frage' }
  | ({ art: 'da' } & TabInfo)
  | { art: 'weg'; tab: string }
  | { art: 'uebergabe'; an: string; id: string; pdf: Uint8Array; quelle: QuelleApp }
  | { art: 'ergebnis'; id: string; ok: boolean; text: string };

/** Den Tab wählen, der zuletzt im Vordergrund war (sichtbare zuerst). */
export function tabWaehlen(tabs: TabInfo[]): TabInfo | undefined {
  return [...tabs].sort((a, b) => Number(b.sichtbar) - Number(a.sichtbar) || b.aktiv - a.aktiv)[0];
}

/** Adressen, unter denen die sendenden Apps laufen */
export function herkunftErlaubt(origin: string): boolean {
  if (/^https:\/\/(memo|kraefteuebersicht|fuehrungsharke|schadenkonto)\.tz-lehrte\.de$/.test(origin) || origin === 'https://lukas2138.github.io') return true;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}
