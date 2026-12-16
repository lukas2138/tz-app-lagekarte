// Wächter für die Pflegeregel (CLAUDE.md, übernommen aus tz-app-einsatztagebuch): Jeder Knopf der Oberfläche muss in der Anleitung vorkommen.
// Wird ein Knopf umbenannt oder neu eingeführt, schlägt der Test fehl, bis anleitung.html angepasst ist.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const lies = (d: string): string => readFileSync(resolve(import.meta.dirname, '..', d), 'utf8');
const nurText = (html: string): string =>
  html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');

describe('Anleitung', () => {
  const app = lies('index.html');
  const anleitung = nurText(lies('anleitung.html'));

  it('nennt jeden Knopf der App', () => {
    const knoepfe = [...app.matchAll(/<(?:button|label)[^>]*class="knopf[^"]*"[^>]*>([\s\S]*?)<\/(?:button|label)>/g)]
      .map((m) => nurText((m[1] ?? '').replace(/<span class="nur-schmal">[\s\S]*?<\/span>/g, '')).replace(/^[^\p{L}]+/u, '').replace(/\s*…$/, '').trim())
      .filter((t) => t.length > 2 && !/^(Abbrechen|Übernehmen|Eintragen|Löschen|Leeren)$/.test(t));
    const fehlend = knoepfe.filter((k) => !anleitung.includes(k));
    expect(fehlend).toEqual([]);
  });

  it('beschreibt das Zeitformat', () => {
    expect(anleitung).toContain('TThhmmMMMJJ');
    expect(anleitung).toContain('hhmm');
  });
});
