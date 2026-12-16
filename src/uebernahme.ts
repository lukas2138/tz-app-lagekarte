// Übernahme in eine Lage: Vorhandenes wird an der Kennung erkannt und aktualisiert. Die Lage des Nummernmarkers bleibt dabei erhalten.

import type { Fund } from './einlesen';
import { bezeichnung } from './einlesen';
import type { Lage } from './typen';

/** Übernimmt alles außer ganzen Lagekarten; liefert den Text für die Rückmeldung */
export function uebernehmen(l: Lage, f: Exclude<Fund, { art: 'lagekarte' }>, jetzt = new Date().toISOString()): string {
  const name = bezeichnung(f);
  const zaehlen = (neu: number, alt: number): string => (neu + alt === 1 ? (neu ? 'übernommen' : 'aktualisiert') : [neu ? `${neu} neu` : '', alt ? `${alt} aktualisiert` : ''].filter(Boolean).join(', '));
  switch (f.art) {
    case 'schadenkonten': {
      let [neu, alt] = [0, 0];
      for (const konto of f.konten) {
        const da = l.konten.find((k) => k.konto.id === konto.id);
        if (da) {
          da.konto = konto;
          da.eingang = jetzt;
          alt++;
        } else {
          l.konten.push({ konto, pos: null, eingang: jetzt });
          neu++;
        }
      }
      const offen = l.konten.filter((k) => !k.pos).length;
      return `${name}: ${zaehlen(neu, alt)}.${offen ? ` ${offen} noch nicht auf der Karte – rechts „Auf Karte setzen“ tippen.` : ''}`;
    }
    case 'memo': {
      let [neu, alt] = [0, 0];
      for (const memo of f.memos) {
        const da = l.memos.find((m) => m.memo.id === memo.id);
        if (da) {
          da.memo = memo;
          da.eingang = jetzt;
          alt++;
        } else {
          l.memos.push({ memo, eingang: jetzt });
          neu++;
        }
      }
      return `${name}: ${zaehlen(neu, alt)}.`;
    }
    case 'kraefteuebersicht': {
      const alt = !!l.kraefte;
      l.kraefte = f.kraefte;
      return `${name} ${alt ? 'aktualisiert' : 'übernommen'}.`;
    }
    case 'fuehrungsharke': {
      const alt = !!l.harke;
      l.harke = f.harke;
      return `${name} ${alt ? 'aktualisiert' : 'übernommen'}.`;
    }
  }
}

/** Einsatzbezeichnung der übernommenen Daten; leer, wenn sie keine tragen */
export const einsatzVon = (f: Fund): string => (f.art === 'kraefteuebersicht' ? f.kraefte.einsatz.trim() : f.art === 'fuehrungsharke' ? f.harke.einsatz.trim() : '');
