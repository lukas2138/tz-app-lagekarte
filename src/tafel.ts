// Kästen der Lagekarte am Bildschirm (ohne die Detailkarte): blaue Leiste, Führungsharke, Kräfteübersicht, Schadenskonten, Memo, Termine, Legende.

import type { StaerkeTeile } from './blatt';
import { harkenSvg, harkenbild } from './harkenbild';
import { GRUPPEN, einheitName, einheitenIn, kontoInhalt, kurzeZeit, legende, nachNummer, staerkeVorOrt, summe } from './inhalt';
import type { KontoAufKarte, Lage } from './typen';
import { zeichen, zeichenSvg } from './zeichen';
import { klartext, taktisch, uhrzeit } from './zeit';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
export const esc = (s: string): string => s.replace(/[&<>"']/g, (z) => `&#${z.charCodeAt(0)};`);
const mitUmbruch = (s: string): string => esc(s).replace(/\r?\n/g, '<br>');

export const staerkeHtml = (s: StaerkeTeile | null): string => (s ? `<span class="staerke">${s.vorn}<u>${s.gesamt}</u></span>` : '');

/** Zeichen in einem Feld fester Größe, für Listen */
const bild = (id: string, b: number, h: number): string => {
  const z = zeichen(id);
  return z ? `<span class="tz" style="width:${b}px;height:${h}px" title="${esc(z.n)}">${zeichenSvg(z)}</span>` : '';
};

let messCtx: CanvasRenderingContext2D | null = null;
function messen(t: string, g: number): number {
  messCtx ??= document.createElement('canvas').getContext('2d');
  if (!messCtx) return t.length * g * 0.55;
  messCtx.font = `${g}px ${getComputedStyle(document.body).fontFamily}`;
  return messCtx.measureText(t).width;
}

export function leisteRendern(l: Lage): void {
  // Zahl und Einheit nicht auf zwei Zeilen trennen
  $('w-text').textContent = l.wetter?.text.replace(/(\d) (?=°C|Bft)/g, '$1\u00a0') ?? 'eintragen';
  const w = l.wetter;
  $('w-kopf').textContent = `Wetter am Einsatzort${w ? ` (${w.quelle === 'hand' ? 'von Hand' : 'DWD'}${w.zeit ? `, ${uhrzeit(w.zeit)}` : ''})` : ''}`;
  $('btn-wetter').title = w?.quelle === 'internet' ? `Messstelle ${w.ort}, ${klartext(w.zeit)}. Tippen für weitere Angaben.` : 'Wetter aus dem Internet laden oder von Hand eintragen';
  $('stand').textContent = taktisch(l.geaendert);
  $('stand').title = `letzte Änderung ${klartext(l.geaendert)}`;
  $('staerke').innerHTML = staerkeHtml(staerkeVorOrt(l)) || '–';
}

export function harkeRendern(l: Lage): void {
  const el = $('harke');
  $('harke-stand').textContent = l.harke ? taktisch(l.harke.zeit) : '';
  if (!l.harke?.stellen.length) {
    el.innerHTML = '<p class="leer">Noch nichts übernommen. In der App „Führungsharke“ „An Lagekarte übergeben“ tippen oder hier „⤒ Einlesen“.</p>';
    return;
  }
  el.innerHTML = harkenSvg(harkenbild(l.harke.stellen, 300, messen));
}

export function kraefteRendern(l: Lage): void {
  const el = $('kraefte');
  $('kraefte-stand').textContent = l.kraefte ? taktisch(l.kraefte.zeit) : '';
  if (!l.kraefte?.einheiten.length) {
    el.innerHTML = '<p class="leer">Noch nichts übernommen. In der App „Kräfteübersicht“ „An Lagekarte übergeben“ tippen oder hier „⤒ Einlesen“.</p>';
    return;
  }
  el.innerHTML = GRUPPEN.map((g) => {
    const es = einheitenIn(l, g.sp);
    if (!es.length) return '';
    const zeilen = es
      .map((e) => `<tr><th scope="row"><span class="einheit">${bild(e.z, 34, 23)}<span>${esc(einheitName(e))}</span></span></th><td>${staerkeHtml(summe([e]))}</td><td class="zeit">${esc(kurzeZeit(e[g.zeit]))}</td></tr>`)
      .join('');
    return `<section class="gruppe"><header><h3>${g.name}</h3>${staerkeHtml(summe(es))}</header><table><tbody>${zeilen}</tbody></table></section>`;
  }).join('');
}

export function kontoKurz(k: KontoAufKarte): string {
  const i = kontoInhalt(k.konto);
  const schaeden = i.schaeden.map((s) => `<li>${bild(s.z, 30, 24)}<span>${s.n ? `<b>${esc(s.n)}</b> ` : ''}${mitUmbruch(s.t)}</span></li>`).join('');
  const kraefte = i.kraefte.length || i.staerke ? `${i.kraefte.map((z) => bild(z, 40, 27)).join('')}${staerkeHtml(i.staerke)}` : '<b>noch keine Kräfte</b>';
  return `<div class="konto-kopf"><span class="kreis rot">${esc(i.nr)}</span><span><strong>${esc(i.ort)}</strong>${i.zusatz ? `<br>${esc(i.zusatz)}` : ''}</span></div>
    <div><b>Führungskraft</b> ${esc(i.el || 'offen')}${i.fm ? `<br><b>Fm</b> ${esc(i.fm)}` : ''}</div>
    ${schaeden ? `<ul class="schaeden">${schaeden}</ul>` : ''}
    <div class="konto-kraefte">${kraefte}</div>`;
}

export function kontenRendern(l: Lage): void {
  const el = $('konten');
  const konten = [...l.konten].sort((a, b) => nachNummer(a.konto, b.konto));
  const [a, b] = [konten[0]?.konto.nr.trim(), konten.at(-1)?.konto.nr.trim()];
  $('konten-titel').textContent = `Schadenskonten${a ? ` ${a}${b && b !== a ? `–${b}` : ''}` : ''}`;
  const offen = konten.filter((k) => !k.pos).length;
  $('konten-offen').hidden = !offen;
  $('konten-offen').textContent = `${offen} noch nicht auf der Karte`;
  if (!konten.length) {
    el.innerHTML = '<p class="leer">Noch nichts übernommen. In der App „Schadenkonten“ „An Lagekarte übergeben“ tippen oder hier „⤒ Einlesen“.</p>';
    return;
  }
  el.innerHTML = konten
    .map((k) => `<article class="konto" data-konto="${esc(k.konto.id)}">${kontoKurz(k)}
      <div class="konto-knoepfe">${
        k.pos
          ? '<button class="knopf klein" data-konto-aktion="zeigen">Auf Karte zeigen</button>'
          : '<button class="knopf klein primaer" data-konto-aktion="setzen">Auf Karte setzen</button>'
      }<button class="knopf klein" data-konto-aktion="blatt">Blatt</button><button class="knopf klein gefahr" data-konto-aktion="entfernen">Entfernen</button></div></article>`)
    .join('');
}

export function memosRendern(l: Lage): void {
  const el = $('memos');
  const memos = [...l.memos].map((m) => m.memo).sort(nachNummer);
  el.innerHTML = memos.length
    ? memos
        .map((m) => `<article class="memo" data-memo="${esc(m.id)}"><header><span class="kreis gelb">${esc(m.nr.trim())}</span><strong>${esc(m.betreff.trim() || 'ohne Betreff')}</strong><button class="knopf-flach" data-memo-weg aria-label="Memo ${esc(m.nr)} entfernen" title="Memo entfernen">✕</button></header>
          <p>${mitUmbruch(m.inhalt)}</p>${m.verfasser || m.zeit ? `<small>${esc([m.verfasser.trim(), m.zeit ? taktisch(m.zeit) : ''].filter(Boolean).join(', '))}</small>` : ''}</article>`)
        .join('')
    : '<p class="leer">Noch nichts übernommen. In der App „Memo“ „An Lagekarte übergeben“ tippen oder hier „⤒ Einlesen“.</p>';
}

export function termineRendern(l: Lage): void {
  $('termine').innerHTML = l.termine
    .map((t) => `<li data-termin="${esc(t.id)}"><input class="t-zeit" value="${esc(t.zeit)}" maxlength="20" placeholder="hhmm" aria-label="Uhrzeit" autocomplete="off"><input class="t-text" value="${esc(t.t)}" maxlength="200" aria-label="Hinweis oder Termin" autocomplete="off"><button class="knopf-flach" data-termin-weg aria-label="Eintrag entfernen" title="Entfernen">✕</button></li>`)
    .join('');
}

export function legendeRendern(l: Lage): void {
  const e = legende(l);
  $('legende').innerHTML = e.length
    ? e
        .map((x) => {
          const s = x.art === 'nummer' ? '<span class="kreis rot mini"></span>'
            : x.art === 'raum' ? '<span class="l-strich" style="border-top:4px dashed #003399"></span>'
            : x.art === 'linie' ? `<span class="l-strich" style="border-top:4px ${x.strich ? 'dashed' : 'solid'} ${x.farbe}"></span>`
            : x.art === 'flaeche' ? `<span class="l-flaeche" style="border:2px ${x.strich ? 'dashed' : 'solid'} ${x.farbe};background:${x.farbe}26"></span>`
            : bild(x.z, 30, 22);
          return `<li>${s}<span>${esc(x.text)}</span></li>`;
        })
        .join('')
    : '<li class="leer">Wird aus den Einträgen auf der Karte erzeugt.</li>';
}

export function alleRendern(l: Lage): void {
  leisteRendern(l);
  harkeRendern(l);
  kraefteRendern(l);
  kontenRendern(l);
  memosRendern(l);
  termineRendern(l);
  legendeRendern(l);
}
