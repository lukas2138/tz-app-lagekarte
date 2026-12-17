// Wetter für eine Koordinate: offene Daten des Deutschen Wetterdienstes über Bright Sky (https://brightsky.dev/, ohne Anmeldung).
// Übertragen wird nur die auf etwa 1 km gerundete Koordinate. Die Werte kommen von der nächstgelegenen Messstelle.

import type { Punkt, Wetter } from './typen';

const ADRESSE = 'https://api.brightsky.dev/current_weather';

const RICHTUNGEN = ['Nord', 'Nordost', 'Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest'] as const;
/** Richtung, aus der der Wind kommt (meteorologische Angabe) */
export const himmelsrichtung = (grad: number): string => RICHTUNGEN[Math.round((((grad % 360) + 360) % 360) / 45) % 8] ?? '';

/** obere Grenzen der Beaufort-Stufen 0 bis 11 in km/h */
const BFT = [1, 5, 11, 19, 28, 38, 49, 61, 74, 88, 102, 117];
export function beaufort(kmh: number): number {
  const i = BFT.findIndex((g) => Math.round(kmh) <= g);
  // unter 1 km/h ist Windstille
  return i === -1 ? 12 : i === 0 && kmh < 1 ? 0 : Math.max(1, i);
}

const NIEDERSCHLAG: Readonly<Record<string, string>> = {
  rain: 'Regen', sleet: 'Schneeregen', snow: 'Schnee', hail: 'Hagel', thunderstorm: 'Gewitter', fog: 'Nebel',
};

const zahl = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Antwort von Bright Sky → Anzeige; null, wenn keine brauchbaren Werte darin stehen */
export function wetterLesen(o: unknown): Wetter | null {
  const a = (o ?? {}) as { weather?: Record<string, unknown>; sources?: Record<string, unknown>[] };
  const w = a.weather;
  if (!w) return null;
  const teile: string[] = [];
  const temp = zahl(w.temperature);
  if (temp !== null) teile.push(`${Math.round(temp) || 0} °C`);
  const wolken = zahl(w.cloud_cover);
  const lage = NIEDERSCHLAG[String(w.condition)] ?? (wolken === null ? '' : wolken < 13 ? 'klar' : wolken < 63 ? 'wolkig' : wolken < 88 ? 'stark bewölkt' : 'bedeckt');
  if (lage) teile.push(lage);
  const wind = zahl(w.wind_speed_10) ?? zahl(w.wind_speed_30) ?? zahl(w.wind_speed_60);
  if (wind !== null) {
    const richtung = zahl(w.wind_direction_10) ?? zahl(w.wind_direction_30) ?? zahl(w.wind_direction_60);
    const b = beaufort(wind);
    const boe = zahl(w.wind_gust_speed_10) ?? zahl(w.wind_gust_speed_30) ?? zahl(w.wind_gust_speed_60);
    const bb = boe === null ? 0 : beaufort(boe);
    const boeen = bb >= 6 && bb > b ? ` (Böen ${bb})` : '';
    const woher = richtung === null ? 'Richtung unbekannt' : `aus ${himmelsrichtung(richtung)} (${Math.round(richtung)}°)`;
    teile.push(b === 0 ? 'windstill' : `Wind ${woher}, ${b} Bft${boeen}`);
  }
  if (!teile.length) return null;
  const q = (a.sources ?? []).find((s) => s.id === w.source_id) ?? a.sources?.[0];
  const km = q ? zahl(q.distance) : null;
  const ort = q ? `${String(q.station_name ?? '')}${km === null ? '' : `, ${Math.round(km / 1000)} km entfernt`}` : '';
  return { quelle: 'internet', text: teile.join(', '), zeit: String(w.timestamp ?? ''), ort };
}

export async function wetterHolen(p: Punkt): Promise<Wetter> {
  const abbruch = new AbortController();
  const uhr = setTimeout(() => abbruch.abort(), 12000);
  try {
    const r = await fetch(`${ADRESSE}?lat=${p[0].toFixed(2)}&lon=${p[1].toFixed(2)}`, { signal: abbruch.signal });
    if (r.status === 404) throw new Error('Für diesen Ort gibt es keine Messstelle des Deutschen Wetterdienstes in der Nähe.');
    if (!r.ok) throw new Error('Der Wetterdienst antwortet gerade nicht.');
    const w = wetterLesen(await r.json());
    if (!w) throw new Error('Der Wetterdienst liefert für diesen Ort gerade keine Werte.');
    return w;
  } catch (e) {
    if (e instanceof TypeError || (e as Error).name === 'AbortError') throw new Error('Keine Verbindung zum Wetterdienst (Internetverbindung?).');
    throw e;
  } finally {
    clearTimeout(uhr);
  }
}
