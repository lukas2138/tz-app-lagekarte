// Übernommen aus tz-app-kraefteuebersicht (src/typen.ts). Ändert sich dort der Aufbau der Daten, hier nachziehen.

// Datentypen der Kräfteübersicht nach der Vorlage (Spalten „Angefordert“, „Auf dem Marsch“, „Einsatzstelle“) und Normalisierung
// gespeicherter bzw. eingelesener Daten.

/** Spalten der Vorlage: a = Angefordert, m = Auf dem Marsch, e = Einsatzstelle */
export type Spalte = 'a' | 'm' | 'e';
export const SPALTEN: readonly Spalte[] = ['a', 'm', 'e'];
export const SPALTE_NAME: Readonly<Record<Spalte, string>> = { a: 'Angefordert', m: 'Auf dem Marsch', e: 'Einsatzstelle' };

/** Stärke wie in tz-app-schadenkonten: Führer, Unterführer, Helfer (Gesamt wird berechnet) */
export type Staerke = [string, string, string];

export interface Einheit {
  /** bleibt beim Wechsel der Spalte und über alle Stände gleich */
  id: string;
  /** Kennung des taktischen Zeichens, z. B. „THW_Einheiten/Zugtrupp“ (wie in tz-app-schadenkonten); leer = ohne Zeichen */
  z: string;
  name: string;
  st: Staerke;
  herkunft: string;
  bemerkung: string;
  spalte: Spalte;
  /** Zeitpunkte (ISO) zu den drei Spalten: angefordert, abgerückt, eingetroffen; leer = nicht eingetragen */
  za: string;
  zm: string;
  ze: string;
}

/** Festgeschriebener Stand. `h` ist zugleich seine Kennung. */
export interface Stand {
  /** Kennung der Übersicht, zu der der Stand gehört */
  ueb: string;
  /** laufende Nummer innerhalb der Übersicht */
  nr: string;
  einsatz: string;
  zeit: string;
  einheiten: Einheit[];
  /** Prüfsumme (SHA-256); leer nur beim Arbeitsstand in der PDF */
  h: string;
}

export interface Uebersicht {
  id: string;
  einsatz: string;
  /** Arbeitsstand – laufend änderbar */
  einheiten: Einheit[];
  /** festgeschriebene Stände, ältester zuerst */
  staende: Stand[];
  erstellt: string;
  geaendert?: string;
  /** nur lokal: Übersicht wurde auf dieses Gerät eingelesen und nicht hier angelegt */
  eingelesen?: boolean;
}

const str = (v: unknown): string => (v == null ? '' : String(v));
/** Zeitangaben aus fremden Daten: nur gültige übernehmen */
const zeitpunkt = (v: unknown): string => (Number.isNaN(new Date(str(v)).getTime()) ? '' : str(v));
const objekt = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const liste = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(objekt) : []);

/** Nur Ziffern, höchstens drei Stellen */
export const staerkeZahl = (v: unknown): string => str(v).replace(/\D+/g, '').slice(0, 3);

function alsEinheit(r: Record<string, unknown>): Einheit {
  const st = Array.isArray(r.st) ? r.st : [];
  return {
    id: str(r.id),
    z: str(r.z),
    name: str(r.name),
    st: [staerkeZahl(st[0]), staerkeZahl(st[1]), staerkeZahl(st[2])],
    herkunft: str(r.herkunft),
    bemerkung: str(r.bemerkung),
    spalte: SPALTEN.includes(r.spalte as Spalte) ? (r.spalte as Spalte) : 'a',
    za: zeitpunkt(r.za),
    zm: zeitpunkt(r.zm),
    ze: zeitpunkt(r.ze),
  };
}

export function standNormalisieren(o: unknown): Stand | null {
  if (!objekt(o) || !o.ueb) return null;
  return { ueb: str(o.ueb), nr: str(o.nr), einsatz: str(o.einsatz), zeit: zeitpunkt(o.zeit), einheiten: liste(o.einheiten).map(alsEinheit), h: str(o.h) };
}

/** Bringt beliebige (z. B. eingelesene) Daten in die aktuelle Form. */
export function normalisieren(o: unknown): Uebersicht | null {
  if (!objekt(o) || !o.id) return null;
  const id = str(o.id);
  const u: Uebersicht = {
    id,
    einsatz: str(o.einsatz),
    einheiten: liste(o.einheiten).map(alsEinheit),
    staende: liste(o.staende)
      .map(standNormalisieren)
      .filter((s): s is Stand => !!s && !!s.h && s.ueb === id),
    erstellt: zeitpunkt(o.erstellt) || new Date().toISOString(),
  };
  if (zeitpunkt(o.geaendert)) u.geaendert = str(o.geaendert);
  if (o.eingelesen === true) u.eingelesen = true;
  return u;
}
