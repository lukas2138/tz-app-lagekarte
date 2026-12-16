import { beforeAll, describe, expect, it } from 'vitest';
import { suchen, zeichen, zeichenLaden } from '../src/zeichen';

beforeAll(zeichenLaden);

describe('Zeichen der Kategorie „Schadenskonten“', () => {
  it('Schadenskonto und Schadensstelle in drei Farben, ohne Nummer und 1 bis 20', () => {
    expect(suchen('', 'Schadenskonten')).toHaveLength(2 * 3 * 21);
    for (const f of ['rot', 'gelb', 'weiß']) for (const a of ['Schadenskonto', 'Schadensstelle']) for (const n of ['', '_1', '_20']) expect(zeichen(`Schadenskonten/${f}/${a}${n}`)).toBeDefined();
  });
  it('steht in Zahlenfolge und wird in beiden Schreibweisen gefunden', () => {
    expect(suchen('', 'Schadenskonten').slice(0, 3).map((z) => z.n)).toEqual(['Schadenskonto rot', 'Schadenskonto rot 1', 'Schadenskonto rot 2']);
    expect(suchen('Schadenkonto gelb', '')).toHaveLength(21);
    expect(suchen('Schadenstelle weiß 7', '').map((z) => z.n)).toContain('Schadensstelle weiß 7');
  });
});
