// Lokale Ablage im Browser (localStorage), je Lage ein Eintrag. Nichts verlässt das Gerät.

import { normalisieren, type Lage } from './typen';

const PRAEFIX = 'tz-lagekarte-lage-';

function schreibe(schluessel: string, wert: string): void {
  try {
    localStorage.setItem(schluessel, wert);
  } catch (e) {
    throw new Error(`Speichern nicht möglich (Speicher voll oder privater Modus). Bitte die Lage als PDF oder Datei sichern. (${String(e)})`);
  }
}

export function hole(id: string): Lage | null {
  try {
    return normalisieren(JSON.parse(localStorage.getItem(PRAEFIX + id) ?? 'null'));
  } catch {
    return null;
  }
}

/** alle Lagen, zuletzt geänderte zuerst */
export function alle(): Lage[] {
  const ids: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(PRAEFIX)) ids.push(k.slice(PRAEFIX.length));
  }
  return ids
    .map(hole)
    .filter((l): l is Lage => !!l)
    .sort((a, b) => b.geaendert.localeCompare(a.geaendert));
}

export const speichere = (l: Lage): void => schreibe(PRAEFIX + l.id, JSON.stringify(l));
export const loesche = (id: string): void => localStorage.removeItem(PRAEFIX + id);
/** Wird eine Lage in einem anderen Tab geändert, meldet das `storage`-Ereignis diesen Schlüssel */
export const schluesselZu = (id: string): string => PRAEFIX + id;
