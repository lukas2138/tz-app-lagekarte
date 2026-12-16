// Taktische Zeichen (Quelle: github.com/jonas-koeritz/Taktische-Zeichen, umgewandelt mit werkzeug/zeichen.py).
// Die Zeichen liegen als reine Pfade vor; App (SVG) und PDF (pdf.ts) zeichnen dieselben Daten. Sie werden beim Start einmal geladen.

/** [Pfad aus M/L/C/Z, Füllung, Linienfarbe, Linienstärke, Ausschnitt (Pfad, Gerade-Ungerade-Regel)] – Farben #RRGGBB oder leer */
export type Form = [d: string, fuellung: string, linie: string, staerke: number, ausschnitt: string];

export interface Zeichen {
  /** Kennung wie in den anderen TZ-Apps, z. B. „THW_Einheiten/Zugtrupp“ */
  id: string;
  /** Kategorie (Ordnername) */
  k: string;
  /** Anzeigename */
  n: string;
  /** sichtbarer Bereich x0, y0, x1, y1 in der Zeichenfläche 256 × 256 */
  b: [number, number, number, number];
  f: Form[];
}

let alle: readonly Zeichen[] = [];
let nachId = new Map<string, Zeichen>();

export async function zeichenLaden(): Promise<void> {
  if (alle.length) return;
  alle = (await import('./zeichen.json')).default as unknown as readonly Zeichen[];
  nachId = new Map(alle.map((z) => [z.id, z]));
}

export const zeichen = (id: string): Zeichen | null => nachId.get(id) ?? null;
export const kategorien = (): string[] => [...new Set(alle.map((z) => z.k))];
export const kategorieName = (k: string): string => k.replace(/_/g, ' – ');
/** Name eines Zeichens; für unbekannte Kennungen der letzte Teil der Kennung */
export const zeichenName = (id: string): string => zeichen(id)?.n ?? (id.split('/').pop() ?? id).replace(/_/g, ' ');

let zaehler = 0;

/** Inhalt des Zeichens in der Zeichenfläche 256 × 256 */
export function zeichenGruppe(z: Zeichen): string {
  return z.f
    .map(([d, fuellung, linie, staerke, ausschnitt]) => {
      const id = ausschnitt ? `zc${++zaehler}` : '';
      const clip = id ? `<clipPath id="${id}"><path d="${ausschnitt}" clip-rule="evenodd"/></clipPath>` : '';
      return `${clip}<path d="${d}" fill="${fuellung || 'none'}"${linie ? ` stroke="${linie}" stroke-width="${staerke}"` : ''}${id ? ` clip-path="url(#${id})"` : ''}/>`;
    })
    .join('');
}

/** Zeichen als <svg>, zugeschnitten auf den sichtbaren Bereich */
export function zeichenSvg(z: Zeichen): string {
  const [x0, y0, x1, y1] = z.b;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}" aria-hidden="true">${zeichenGruppe(z)}</svg>`;
}

/** Suche: alle Begriffe müssen in Name, Kennung oder Kategorie vorkommen; Treffer am Namensanfang zuerst */
export function suchen(text: string, kategorie: string): Zeichen[] {
  const q = text.trim().toLowerCase();
  if (!q) return alle.filter((z) => !kategorie || z.k === kategorie);
  const begriffe = q.split(/\s+/);
  const rang = (z: Zeichen): number => {
    const n = z.n.toLowerCase();
    return (n === q || (z.id.split('/').pop() ?? '').toLowerCase() === q ? 0 : n.startsWith(q) ? 1 : 2) * 2 + (kategorie && z.k !== kategorie ? 1 : 0);
  };
  return alle
    .filter((z) => {
      const name = `${z.n} ${z.id.replace(/[_/]/g, ' ')}`.toLowerCase();
      // die App schreibt „Schadenkonto“, die Zeichen heißen „Schadenskonto“: beides finden
      const heu = `${name} ${name.replace(/schadens/g, 'schaden')}`;
      return begriffe.every((b) => heu.includes(b));
    })
    .sort((a, b) => rang(a) - rang(b));
}
