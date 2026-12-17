import { describe, expect, it } from 'vitest';
import { CodeSammler, ausBytes, ausText, dateiInhalt, PDF_DATEN } from '../src/einlesen';
import { flaeche, laenge, massstab } from '../src/geo';
import { datenEinbetten } from '../src/pdfdaten';
import { hatInhalt, leereLage, normalisieren } from '../src/typen';
import { uebernehmen } from '../src/uebernahme';
import { koordinateLesen, nachUtm, utmText, vonUtm } from '../src/utm';
import { beaufort, himmelsrichtung, wetterLesen } from '../src/wetter';
import { PDFDocument } from 'pdf-lib';

const bytes = (o: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(o));
const konto = (id: string, nr: string, st = 'Musterstraße') => ({ id, nr, st, el: '', fm: '', s: [], k: [] });
const konten = (...k: unknown[]) => ({ format: 'tz-schadenkonten', version: 1, konten: k });
async function konten_(...k: unknown[]) {
  const f = await ausBytes(bytes(konten(...k)));
  if (f.art === 'lagekarte') throw new Error('falsche Art');
  return f;
}

describe('UTM', () => {
  it('rechnet hin und zurück', () => {
    for (const p of [[52.3727, 9.9769], [47.42, 10.98], [54.9, 8.3], [51.2, 14.9]] as const) {
      const q = vonUtm(nachUtm(p[0], p[1]));
      expect(laenge([[p[0], p[1]], q])).toBeLessThan(0.05);
    }
  });
  it('stimmt mit pyproj (EPSG 32632/32633) überein', () => {
    for (const [zone, lat, lng, ost, nord] of [[32, 52.3727, 9.9769, 566505.5, 5802941.3], [32, 47.42, 10.98, 649344.5, 5253739.4], [32, 54.9, 8.3, 455111.1, 6083888.0], [33, 51.2, 14.9, 493013.3, 5672070.8]] as const) {
      const u = nachUtm(lat, lng);
      expect(u.zone).toBe(zone);
      expect(Math.abs(u.ost - ost)).toBeLessThan(0.2);
      expect(Math.abs(u.nord - nord)).toBeLessThan(0.2);
    }
  });
  it('liest Koordinaten in verschiedenen Schreibweisen', () => {
    const u = utmText(nachUtm(52.3749, 9.9748));
    const p = koordinateLesen(u);
    expect(p && laenge([p, [52.3749, 9.9748]])).toBeLessThan(2);
    expect(koordinateLesen('52.3749, 9.9748')).toEqual([52.3749, 9.9748]);
    expect(koordinateLesen('52,3749 9,9748')).toEqual([52.3749, 9.9748]);
    expect(koordinateLesen('Musterstraße 12, Lehrte')).toBeNull();
  });
});

describe('Maße', () => {
  it('Länge und Fläche', () => {
    expect(laenge([[52, 9], [53, 9]]) / 111195).toBeCloseTo(1, 2);
    const a = vonUtm({ zone: 32, ost: 500000, nord: 5800000 });
    const q = [a, vonUtm({ zone: 32, ost: 501000, nord: 5800000 }), vonUtm({ zone: 32, ost: 501000, nord: 5801000 }), vonUtm({ zone: 32, ost: 500000, nord: 5801000 })];
    expect(flaeche(q) / 1e6).toBeCloseTo(1, 1);
  });
  it('Maßstabsleiste nimmt einen glatten Wert', () => {
    expect(massstab(52.4, 14, 120)).toMatchObject({ text: '500 m' });
  });
  it('Wind', () => {
    expect([0.5, 45, 66, 130].map(beaufort)).toEqual([0, 6, 8, 12]);
    expect([0, 230, 359].map(himmelsrichtung)).toEqual(['Nord', 'Südwest', 'Nord']);
  });
  it('Wetter nennt immer die Windrichtung oder dass sie fehlt', () => {
    const text = (w: object): string | undefined => wetterLesen({ weather: { temperature: 4.2, condition: 'rain', ...w } })?.text;
    expect(text({ wind_speed_10: 45, wind_direction_10: 230, wind_gust_speed_10: 66 })).toBe('4 °C, Regen, Wind aus Südwest (230°), 6 Bft (Böen 8)');
    expect(text({ wind_speed_10: 15, wind_direction_10: 0 })).toBe('4 °C, Regen, Wind aus Nord (0°), 3 Bft');
    expect(text({ wind_speed_10: 15, wind_direction_10: null, wind_direction_30: 90 })).toContain('aus Ost (90°)');
    expect(text({ wind_speed_10: 15 })).toBe('4 °C, Regen, Wind Richtung unbekannt, 3 Bft');
    expect(text({ wind_speed_10: 0 })).toBe('4 °C, Regen, windstill');
  });
});

describe('Übernehmen', () => {
  it('Marker bleiben bei erneuter Übergabe an ihrer Stelle, der Inhalt wird aktualisiert', async () => {
    const l = leereLage();
    uebernehmen(l, await konten_(konto('a', '1'), konto('b', '2')));
    const a = l.konten.find((k) => k.konto.id === 'a');
    if (!a) throw new Error();
    a.pos = [52.37, 9.97];
    const text = uebernehmen(l, await konten_(konto('a', '1', 'Beispielweg')));
    expect(l.konten).toHaveLength(2);
    expect(l.konten.find((k) => k.konto.id === 'a')).toMatchObject({ pos: [52.37, 9.97], konto: { st: 'Beispielweg' } });
    expect(text).toContain('1');
  });
  it('erkennt fremde und beschädigte Daten', async () => {
    await expect(ausBytes(bytes({ format: 'etwas-anderes' }))).rejects.toThrow();
    await expect(ausBytes(new Uint8Array([1, 2, 3]))).rejects.toThrow();
    expect(() => ausText('https://example.org/#k=xx')).toThrow();
    expect(() => new CodeSammler().lesen('Hallo')).toThrow();
  });
  it('meldet PDFs ohne eingebettete Daten', async () => {
    const d = await PDFDocument.create();
    d.addPage();
    await expect(ausBytes(await d.save())).rejects.toThrow();
  });
});

describe('Lage speichern und wieder einlesen', () => {
  it('über Datei und PDF', async () => {
    const l = leereLage();
    l.einsatz = 'Sturm Ä';
    l.objekte.push({ id: 'o', art: 'linie', p: [[52.3, 9.9], [52.4, 9.8]], t: 'Anfahrt', farbe: '#D00000', g: 48, pfeil: true });
    expect(hatInhalt(l)).toBe(true);
    const inhalt = dateiInhalt([l]);
    const d = await PDFDocument.create();
    d.addPage();
    await datenEinbetten(d, inhalt, new Date(), PDF_DATEN);
    for (const b of [new TextEncoder().encode(inhalt), await d.save()]) {
      const f = await ausBytes(b);
      expect(f.art).toBe('lagekarte');
      if (f.art === 'lagekarte') expect(f.lagen[0]).toMatchObject({ einsatz: 'Sturm Ä', objekte: [{ t: 'Anfahrt', pfeil: true }] });
    }
  });
  it('verwirft unbrauchbare Felder', () => {
    expect(normalisieren(null)).toBeNull();
    const l = normalisieren({ ...leereLage(), objekte: [{ id: 'x', art: 'linie', p: [['a', 2]] }, 7], ansicht: { m: [999, 0], zoom: 99 } });
    expect(l?.objekte).toEqual([]);
    expect(l?.ansicht.zoom).toBeLessThanOrEqual(19);
  });
});
