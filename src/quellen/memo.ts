// Übernommen aus tz-app-memo (src/typen.ts). Ändert sich dort der Aufbau der Daten, hier nachziehen.

// Datentyp eines Memos nach der Vorlage „MEMO“ (gelbes Zeichen mit Nummer, drei Kopfzeilen, Textfeld) und Normalisierung
// gespeicherter bzw. eingelesener Daten.

export interface Memo {
  id: string;
  /** Nummer im gelben Kreis (Hochzählung wie beim Schadenkonto) */
  nr: string;
  /** Kasten „MEMO“, 1. Zeile */
  betreff: string;
  /** Kasten „MEMO“, 2. Zeile */
  verfasser: string;
  /** Kasten „MEMO“, 3. Zeile: Datum und Uhrzeit (ISO); leer = wird beim Fertigstellen gesetzt */
  zeit: string;
  /** Textfeld */
  inhalt: string;
  /** Prüfsumme (SHA-256) über das festgeschriebene Memo. Leer = Entwurf, der noch bearbeitet werden kann. */
  h: string;
  erstellt: string;
  geaendert?: string;
  /** nur lokal: Memo wurde auf dieses Gerät eingelesen (Link, QR-Code, Datei) und nicht hier geschrieben */
  eingelesen?: boolean;
}

const str = (v: unknown): string => (v == null ? '' : String(v));
/** Zeitangaben aus fremden Daten: nur gültige übernehmen */
const zeitpunkt = (v: unknown): string => (Number.isNaN(new Date(str(v)).getTime()) ? '' : str(v));

/** Bringt beliebige (z. B. eingelesene) Daten in die aktuelle Form. */
export function normalisieren(o: unknown): Memo | null {
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  if (!r.id) return null;
  const m: Memo = {
    id: str(r.id),
    nr: str(r.nr),
    betreff: str(r.betreff),
    verfasser: str(r.verfasser),
    zeit: zeitpunkt(r.zeit),
    inhalt: str(r.inhalt),
    h: str(r.h),
    erstellt: zeitpunkt(r.erstellt) || new Date().toISOString(),
  };
  if (typeof r.geaendert === 'string') m.geaendert = r.geaendert;
  if (r.eingelesen === true) m.eingelesen = true;
  return m;
}
