// Übernommen aus tz-app-schadenkonten (src/typen.ts). Ändert sich dort der Aufbau der Daten, hier nachziehen.

/** Spalte des Schadenkontos: „s“ = Schäden, „k“ = Kräfte */
export type Spalte = 's' | 'k';

/** Stärke nach DV 102: Führer, Unterführer, Helfer (Gesamt wird berechnet) */
export type Staerke = [string, string, string];

export interface EintragSchaden {
  /** Zeichen-ID, z. B. „Personen/Verletzte_Person“ */
  z: string;
  /** Anzahl */
  n: string;
  /** Freitext */
  t: string;
}

export interface EintragKraft extends EintragSchaden {
  st: Staerke;
  /** Funkrufname (nur bei Einheiten) */
  f: string;
}

/** Eintrag, wie ihn das Blatt verarbeitet */
export type Eintrag = EintragSchaden & Partial<Pick<EintragKraft, 'st' | 'f'>>;

export interface Schadenkonto {
  id: string;
  /** Nummer im roten Kreis */
  nr: string;
  /** Schadenstelle (mehrzeilig) */
  st: string;
  /** Führungskraft (Feldname „el“ bleibt aus Kompatibilität mit vorhandenen Daten) */
  el: string;
  /** Fm-Verbindung */
  fm: string;
  s: EintragSchaden[];
  k: EintragKraft[];
  erstellt?: string;
  geaendert?: string;
}

export interface Zeichen {
  id: string;
  /** Kategorie (Ordnername) */
  k: string;
  /** Anzeigename */
  n: string;
}

/** Sichtbarer Bereich eines Zeichens als Anteil der Kantenlänge */
export interface ZeichenBox {
  y0: number;
  y1: number;
}

export interface QrBausteine {
  viewBox: string;
  inhalt: string;
}

export const leereStaerke = (): Staerke => ['', '', ''];

const str = (v: unknown): string => (v == null ? '' : String(v));

function alsStaerke(v: unknown): Staerke {
  if (!Array.isArray(v)) return leereStaerke();
  return [str(v[0]), str(v[1]), str(v[2])];
}

/** Bringt beliebige (z. B. ältere oder importierte) Daten in die aktuelle Form. */
export function normalisieren(o: unknown): Schadenkonto | null {
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  const liste = (v: unknown): Record<string, unknown>[] =>
    Array.isArray(v) ? v.filter((e): e is Record<string, unknown> => !!e && typeof e === 'object') : [];
  const k: Schadenkonto = {
    id: str(r.id),
    nr: str(r.nr),
    st: str(r.st),
    el: str(r.el),
    fm: str(r.fm),
    s: liste(r.s).map((e) => ({ z: str(e.z), n: str(e.n), t: str(e.t) })),
    k: liste(r.k).map((e) => ({ z: str(e.z), n: str(e.n), t: str(e.t), f: str(e.f), st: alsStaerke(e.st) })),
  };
  if (typeof r.erstellt === 'string') k.erstellt = r.erstellt;
  if (typeof r.geaendert === 'string') k.geaendert = r.geaendert;
  return k;
}
