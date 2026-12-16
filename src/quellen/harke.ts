// Übernommen aus tz-app-fuehrungsharke (src/typen.ts). Ändert sich dort der Aufbau der Daten, hier nachziehen.

// Datentypen der Führungsharke nach der Vorlage (Führungsstellen und Einheiten untereinander, jeweils der übergeordneten unterstellt)
// und Normalisierung gespeicherter bzw. eingelesener Daten.

/** Stärke wie in tz-app-schadenkonten: Führer, Unterführer, Helfer (Gesamt wird berechnet) */
export type Staerke = [string, string, string];

/** Höchstzahl der Zeichen neben dem Hauptzeichen, z. B. Fachberater oder Zugtrupp */
export const ZUSATZ_MAX = 3;

export type Betrieb = [kanal: string, hoch: string, runter: string];

/** Führungsstelle, Einheit oder Person in der Harke */
export interface Stelle {
  /** bleibt über alle Stände gleich; bei übernommenen Einheiten die Kennung aus der Kräfteübersicht */
  id: string;
  /** Kennung der übergeordneten Stelle; leer = oberste Ebene */
  ueber: string;
  /** Kennung des taktischen Zeichens, z. B. „Führungsstellen/EL“; leer = ohne Zeichen */
  z: string;
  /** Träger unten rechts im Zeichen einer Führungsstelle, z. B. „FW“ oder „THW“ */
  traeger: string;
  /** Zeichen rechts daneben (Kennungen) */
  zusatz: string[];
  name: string;
  st: Staerke;
  /** Funkrufname */
  ruf: string;
  /** k = Kanal (analog), r = Rufgruppe (digital) */
  funk: 'k' | 'r';
  /** Kanal bzw. Rufgruppe, zur übergeordneten (↑) und zu den unterstellten (↓) Stellen */
  kanal: string;
  hoch: string;
  runter: string;
  /**
   * Betriebsart zu kanal, hoch und runter. Analog: Sprechart (G, W) und Band (O, U), z. B. „GU“; digital: „DMO“ oder „TMO“.
   * Nicht gewählt = leer bzw. Buchstabe fehlt.
   */
  betrieb: Betrieb;
  mobil: string;
  herkunft: string;
  bemerkung: string;
}

/** Festgeschriebener Stand. `h` ist zugleich seine Kennung. */
export interface Stand {
  /** Kennung der Harke, zu der der Stand gehört */
  harke: string;
  /** laufende Nummer innerhalb der Harke */
  nr: string;
  einsatz: string;
  zeit: string;
  stellen: Stelle[];
  /** Prüfsumme (SHA-256); leer nur beim Arbeitsstand in der PDF */
  h: string;
}

export interface Harke {
  id: string;
  einsatz: string;
  /** Arbeitsstand – laufend änderbar; jede Stelle steht vor den ihr unterstellten */
  stellen: Stelle[];
  /** festgeschriebene Stände, ältester zuerst */
  staende: Stand[];
  erstellt: string;
  geaendert?: string;
  /** nur lokal: Harke wurde auf dieses Gerät eingelesen und nicht hier angelegt */
  eingelesen?: boolean;
}

export const str = (v: unknown): string => (v == null ? '' : String(v));
/** Zeitangaben aus fremden Daten: nur gültige übernehmen */
const zeitpunkt = (v: unknown): string => (Number.isNaN(new Date(str(v)).getTime()) ? '' : str(v));
export const objekt = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export const liste = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(objekt) : []);

/** Nur Ziffern, höchstens drei Stellen */
export const staerkeZahl = (v: unknown): string => str(v).replace(/\D+/g, '').slice(0, 3);
export function alsStaerke(v: unknown): Staerke {
  const st = Array.isArray(v) ? v : [];
  return [staerkeZahl(st[0]), staerkeZahl(st[1]), staerkeZahl(st[2])];
}

const BETRIEB = { k: /^[GW]?[OU]?$/, r: /^(DMO|TMO)?$/ } as const;
/** Nur Betriebsarten, die zur Funkart passen */
export function alsBetrieb(v: unknown, funk: Stelle['funk']): Betrieb {
  const w = Array.isArray(v) ? v : [];
  return [0, 1, 2].map((i) => (BETRIEB[funk].test(str(w[i])) ? str(w[i]) : '')) as Betrieb;
}

function alsStelle(r: Record<string, unknown>): Stelle {
  return {
    id: str(r.id),
    ueber: str(r.ueber),
    z: str(r.z),
    traeger: str(r.traeger),
    zusatz: (Array.isArray(r.zusatz) ? r.zusatz : []).map(str).filter(Boolean).slice(0, ZUSATZ_MAX),
    name: str(r.name),
    st: alsStaerke(r.st),
    ruf: str(r.ruf),
    funk: r.funk === 'r' ? 'r' : 'k',
    kanal: str(r.kanal),
    hoch: str(r.hoch),
    runter: str(r.runter),
    betrieb: alsBetrieb(r.betrieb, r.funk === 'r' ? 'r' : 'k'),
    mobil: str(r.mobil),
    herkunft: str(r.herkunft),
    bemerkung: str(r.bemerkung),
  };
}

/**
 * Bringt die Stellen in die Reihenfolge der Harke: jede vor den ihr unterstellten, Nachbarn in der bisherigen Folge.
 * Fehlt die übergeordnete Stelle oder unterstehen sich Stellen gegenseitig, kommen sie auf die oberste Ebene. Doppelte Kennungen entfallen.
 */
export function ordnen(stellen: Stelle[]): Stelle[] {
  const nachId = new Map<string, Stelle>();
  for (const s of stellen) if (s.id && !nachId.has(s.id)) nachId.set(s.id, s);
  const kinder = new Map<string, Stelle[]>();
  for (const s of nachId.values()) {
    const ueber = nachId.has(s.ueber) ? s.ueber : '';
    kinder.set(ueber, [...(kinder.get(ueber) ?? []), s.ueber === ueber ? s : { ...s, ueber }]);
  }
  const aus: Stelle[] = [];
  const gesehen = new Set<string>();
  const ast = (s: Stelle): void => {
    if (gesehen.has(s.id)) return;
    gesehen.add(s.id);
    aus.push(s);
    for (const k of kinder.get(s.id) ?? []) ast(k);
  };
  for (const s of kinder.get('') ?? []) ast(s);
  // übrig bleiben nur Kreise
  for (const s of nachId.values()) if (!gesehen.has(s.id)) ast({ ...s, ueber: '' });
  return aus;
}

export function standNormalisieren(o: unknown): Stand | null {
  if (!objekt(o) || !o.harke) return null;
  return { harke: str(o.harke), nr: str(o.nr), einsatz: str(o.einsatz), zeit: zeitpunkt(o.zeit), stellen: ordnen(liste(o.stellen).map(alsStelle)), h: str(o.h) };
}

/** Bringt beliebige (z. B. eingelesene) Daten in die aktuelle Form. */
export function normalisieren(o: unknown): Harke | null {
  if (!objekt(o) || !o.id) return null;
  const id = str(o.id);
  const u: Harke = {
    id,
    einsatz: str(o.einsatz),
    stellen: ordnen(liste(o.stellen).map(alsStelle)),
    staende: liste(o.staende)
      .map(standNormalisieren)
      .filter((s): s is Stand => !!s && !!s.h && s.harke === id),
    erstellt: zeitpunkt(o.erstellt) || new Date().toISOString(),
  };
  if (zeitpunkt(o.geaendert)) u.geaendert = str(o.geaendert);
  if (o.eingelesen === true) u.eingelesen = true;
  return u;
}
