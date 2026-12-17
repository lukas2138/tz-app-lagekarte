import './style.css';
import { blattAnzeige } from './blattbild';
import { CodeSammler, ausBytes, ausUebergabe, bezeichnung, dateiInhalt, type Fund } from './einlesen';
import { geraeteVerbinden } from './empfang';
import { etbGeraet } from './etb/geraete';
import { ETB_ADRESSE, ETB_FENSTER, EtbBruecke, anEtbUebergeben } from './etb/uebergabe';
import { flaeche, flaecheText, laenge, laengeText, mitte, entfernung } from './geo';
import { nachNummer } from './inhalt';
import { KANAL, NACHRICHT, herkunftErlaubt, type KanalNachricht } from './kanal';
import { Karte, type Werkzeug } from './karte';
import { APP_NAME, istQuelle, type Dokument, type Geraet, type QuelleApp } from './kopplung';
import { dateiName, pdfErzeugen } from './pdf';
import * as posteingang from './posteingang';
import { KameraLeser, codeAusDatei, kameraVerfuegbar } from './qrleser';
import type { Schadenkonto } from './quellen/konto';
import * as speicher from './speicher';
import { alleRendern, esc, kontoKurz, kontenRendern, legendeRendern, leisteRendern, memosRendern, termineRendern } from './tafel';
import './thema';
import { FARBEN, OBJEKT_NAME, hatInhalt, leereLage, neueId, type Hintergrund, type Lage, type Objekt, type Punkt } from './typen';
import { einsatzVon, uebernehmen } from './uebernahme';
import { koordinateLesen, nachUtm, utmText } from './utm';
import { wetterHolen } from './wetter';
import { kategorieName, kategorien, suchen, zeichenLaden, zeichenName, zeichenSvg } from './zeichen';
import { klartext, taktisch } from './zeit';

// ---------- Hilfen ----------

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Element #${id} fehlt`);
  return el as T;
}
const dialog = (id: string): HTMLDialogElement => $<HTMLDialogElement>(id);

let toastZeit = 0;
function melden(text: string, dauer = 4000): void {
  const m = $('toast');
  m.textContent = text;
  m.classList.add('sichtbar');
  clearTimeout(toastZeit);
  toastZeit = window.setTimeout(() => m.classList.remove('sichtbar'), dauer);
}
const fehlerText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const fehler = (e: unknown): void => melden(fehlerText(e), 9000);

/** Führt eine Aktion aus, sperrt dabei den Knopf und meldet Fehler. */
async function mitKnopf(knopf: HTMLButtonElement, f: () => void | Promise<void>): Promise<void> {
  if (knopf.disabled) return;
  knopf.disabled = true;
  try {
    await f();
  } catch (e) {
    fehler(e);
  } finally {
    knopf.disabled = false;
  }
}
function beiKlick(id: string, f: () => void | Promise<void>): void {
  const k = $<HTMLButtonElement>(id);
  k.addEventListener('click', () => void mitKnopf(k, f));
}

function herunterladen(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

// ---------- Zustand ----------

const AKTIV = 'tz-lagekarte-aktiv';

function ersteLage(): Lage {
  const gemerkt = speicher.hole(localStorage.getItem(AKTIV) ?? '');
  return gemerkt ?? speicher.alle()[0] ?? leereLage();
}
let aktiv: Lage = ersteLage();

/** Speichert. `inhalt`: die Änderung zählt für „Stand (DTG)“, sonst nur Ansicht oder Wetter. */
function sichern(inhalt = true): void {
  if (inhalt) aktiv.geaendert = new Date().toISOString();
  try {
    speicher.speichere(aktiv);
    localStorage.setItem(AKTIV, aktiv.id);
  } catch (e) {
    fehler(e);
  }
  if (inhalt) leisteRendern(aktiv);
}

/** Rückgängig: Folie, Marker, Memos und Termine vor der letzten Änderung */
const schritte: string[] = [];
function vorher(): void {
  schritte.push(JSON.stringify({ objekte: aktiv.objekte, konten: aktiv.konten, memos: aktiv.memos, termine: aktiv.termine }));
  if (schritte.length > 60) schritte.shift();
  $<HTMLButtonElement>('btn-zurueck').disabled = false;
}
function schritteLeeren(): void {
  schritte.length = 0;
  $<HTMLButtonElement>('btn-zurueck').disabled = true;
}
function zurueck(): void {
  const s = schritte.pop();
  if (!s) return;
  Object.assign(aktiv, JSON.parse(s) as Partial<Lage>);
  sichern();
  karte.waehlen(null);
  alleRendern(aktiv);
  $<HTMLButtonElement>('btn-zurueck').disabled = !schritte.length;
}

// ---------- Karte ----------

let schrittOffen = false;
// vor dem ersten Aufbau der Karte noch nicht gesetzt, siehe gewaehlt()
let karte: Karte;

function karteAnlegen(): void {
  karte = new Karte($('karte'), aktiv, {
    vorher,
    geaendert: () => {
      sichern();
      kontenRendern(aktiv);
      legendeRendern(aktiv);
      eigenschaftenRendern();
    },
    gewaehlt: () => {
      schrittOffen = false;
      eigenschaftenRendern();
    },
    werkzeug: (w, hinweis, zeichnet) => {
      for (const b of document.querySelectorAll<HTMLElement>('[data-werkzeug]')) b.setAttribute('aria-pressed', String(b.dataset.werkzeug === w && !(w === 'auswahl' && zeichnet)));
      $('karten-hinweis').hidden = !hinweis;
      $('kh-text').textContent = hinweis;
      $('kh-fertig').hidden = !['linie', 'flaeche', 'raum', 'messen'].includes(w);
    },
    konto: (id) => {
      const k = aktiv.konten.find((e) => e.konto.id === id);
      return k ? `${kontoKurz(k)}<div class="konto-knoepfe"><button class="knopf klein" data-konto-aktion="blatt">Blatt</button><button class="knopf klein gefahr" data-konto-aktion="abnehmen">Von der Karte nehmen</button></div>` : '';
    },
    kontoKnopf: kontoAktion,
    ansicht: () => {
      sichern(false);
      wetterPruefenSpaeter();
    },
  });
}

for (const b of document.querySelectorAll<HTMLButtonElement>('[data-werkzeug]')) {
  b.addEventListener('click', () => {
    const w = b.dataset.werkzeug as Werkzeug;
    if (w === 'zeichen') zeichenWaehlen((id) => karte.werkzeugSetzen('zeichen', id));
    else karte.werkzeugSetzen(w);
  });
}
$('kh-fertig').addEventListener('click', () => {
  const t = karte.fertig();
  if (t) melden(t);
});
$('kh-abbrechen').addEventListener('click', () => karte.werkzeugSetzen('auswahl'));

$('btn-folie').addEventListener('click', () => {
  karte.folieSchalten(!karte.folieAn);
  $('btn-folie').setAttribute('aria-pressed', String(karte.folieAn));
  if (!karte.folieAn) melden('Folie ausgeblendet. Auch die PDF zeigt die Karte dann ohne Folie.');
});
beiKlick('btn-zurueck', zurueck);

document.addEventListener('keydown', (ev) => {
  const ziel = ev.target as HTMLElement;
  if (document.querySelector('dialog[open]') || ziel.closest('input:not([type=range]):not([type=checkbox]), textarea, select')) return;
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z' && !ev.shiftKey) {
    ev.preventDefault();
    if (!karte.letztenPunktWeg()) zurueck();
  } else if (ev.key === 'Escape') {
    if (karte.beschaeftigt) karte.werkzeugSetzen('auswahl');
    else karte.waehlen(null);
  } else if (ev.key === 'Enter' && karte.beschaeftigt && !ziel.closest('button')) {
    const t = karte.fertig();
    if (t) melden(t);
  } else if ((ev.key === 'Delete' || ev.key === 'Backspace') && karte.gewaehlt) {
    ev.preventDefault();
    objektLoeschen();
  }
});

const hintergrund = $<HTMLSelectElement>('f-karte');
hintergrund.addEventListener('change', () => {
  aktiv.hintergrund = hintergrund.value as Hintergrund;
  karte.hintergrundSetzen(aktiv.hintergrund);
  sichern(false);
});

beiKlick('btn-standort', async () => {
  if (!navigator.geolocation) throw new Error('Dieser Browser kann den Standort nicht bestimmen.');
  const p = await new Promise<GeolocationPosition>((ok, nein) =>
    navigator.geolocation.getCurrentPosition(ok, (e) => nein(new Error(e.code === 1 ? 'Der Zugriff auf den Standort ist nicht erlaubt. Bitte im Browser freigeben.' : 'Der Standort lässt sich gerade nicht bestimmen.')), { enableHighAccuracy: true, timeout: 15000 })
  );
  karte.zeigen([p.coords.latitude, p.coords.longitude]);
  melden(`Standort auf etwa ${laengeText(p.coords.accuracy)} genau.`);
});

// ---------- Suche ----------

const treffer = $('suchtreffer');
$('suche').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const text = $<HTMLInputElement>('f-suche').value.trim();
  if (!text) return;
  const k = koordinateLesen(text);
  if (k) {
    treffer.hidden = true;
    karte.zeigen(k);
    melden(`Karte steht auf ${utmText(nachUtm(...k))}.`);
    return;
  }
  void mitKnopf($('suche').querySelector('button') as HTMLButtonElement, async () => {
    const { m } = aktiv.ansicht;
    const rand = `${(m[1] - 1).toFixed(2)},${(m[0] + 0.6).toFixed(2)},${(m[1] + 1).toFixed(2)},${(m[0] - 0.6).toFixed(2)}`;
    let liste: { lat: string; lon: string; display_name: string }[];
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?${new URLSearchParams({ format: 'jsonv2', limit: '6', 'accept-language': 'de', viewbox: rand, q: text })}`);
      if (!r.ok) throw new Error();
      liste = (await r.json()) as typeof liste;
    } catch {
      throw new Error('Die Adresssuche ist nicht erreichbar (Internetverbindung?). Koordinaten lassen sich auch ohne Internet suchen.');
    }
    if (!liste.length) throw new Error(`Zu „${text}“ wurde nichts gefunden.`);
    treffer.innerHTML = liste.map((t, i) => `<li><button type="button" data-i="${i}">${esc(t.display_name)}</button></li>`).join('');
    treffer.hidden = false;
    treffer.onclick = (e) => {
      const t = liste[Number((e.target as HTMLElement).closest<HTMLElement>('[data-i]')?.dataset.i ?? -1)];
      if (!t) return;
      treffer.hidden = true;
      karte.zeigen([Number(t.lat), Number(t.lon)]);
    };
  });
});
$('f-suche').addEventListener('input', () => (treffer.hidden = true));

// ---------- Eigenschaften des gewählten Objekts ----------

/** Die Karte meldet sich schon beim Aufbau; dann ist `karte` noch nicht gesetzt. */
const gewaehlt = (): Objekt | undefined => {
  const id = (karte as Karte | undefined)?.gewaehlt;
  return id ? aktiv.objekte.find((o) => o.id === id) : undefined;
};

$('e-farben').insertAdjacentHTML('beforeend', FARBEN.map((f, i) => `<label style="--f:${f}"><input type="radio" name="farbe" value="${f}" aria-label="${['Rot', 'Blau', 'Grün', 'Orange', 'Schwarz'][i]}"></label>`).join(''));

function eigenschaftenRendern(): void {
  const o = gewaehlt();
  const form = $<HTMLFormElement>('eigenschaften');
  form.hidden = !o;
  if (!o) return;
  $('e-name').textContent = o.art === 'zeichen' ? zeichenName(o.z ?? '') : OBJEKT_NAME[o.art];
  const text = $<HTMLTextAreaElement>('e-text');
  if (document.activeElement !== text) text.value = o.t;
  const zeigen = (id: string, an: boolean): void => void ($(id).hidden = !an);
  const z = o.art === 'zeichen';
  zeigen('e-groesse-feld', z || o.art === 'text');
  const g = $<HTMLInputElement>('e-groesse');
  [g.min, g.max, g.step] = z ? ['24', '240', '4'] : ['10', '60', '1'];
  g.value = String(o.g);
  zeigen('e-dreh-feld', z);
  $<HTMLInputElement>('e-dreh').value = String(o.dreh ?? 0);
  $('e-dreh-wert').textContent = `${o.dreh ?? 0}°`;
  zeigen('e-radius-feld', o.art === 'kreis');
  const r = $<HTMLInputElement>('e-radius');
  if (document.activeElement !== r) r.value = String(o.r ?? '');
  zeigen('e-farben', !z);
  for (const f of form.querySelectorAll<HTMLInputElement>('[name=farbe]')) f.checked = f.value.toUpperCase() === o.farbe.toUpperCase();
  zeigen('e-strich-feld', ['linie', 'flaeche', 'raum', 'kreis'].includes(o.art));
  $<HTMLInputElement>('e-strich').checked = !!o.strich;
  zeigen('e-pfeil-feld', o.art === 'linie');
  $<HTMLInputElement>('e-pfeil').checked = !!o.pfeil;
  zeigen('e-tausch', z);
  $('e-mass').textContent =
    o.art === 'linie' ? `Länge ${laengeText(laenge(o.p))}`
    : o.art === 'flaeche' || o.art === 'raum' ? `Fläche ${flaecheText(flaeche(o.p))}`
    : o.art === 'kreis' ? `Fläche ${flaecheText(Math.PI * (o.r ?? 0) ** 2)}`
    : utmText(nachUtm(...(o.p[0] as Punkt)));
}

function aendern(f: (o: Objekt) => void): void {
  const o = gewaehlt();
  if (!o) return;
  if (!schrittOffen) vorher();
  schrittOffen = true;
  f(o);
  karte.rendern();
  sichern();
  legendeRendern(aktiv);
  eigenschaftenRendern();
}
$('eigenschaften').addEventListener('submit', (ev) => ev.preventDefault());
// jedes Feld ist ein eigener Schritt für „Rückgängig“
$('eigenschaften').addEventListener('focusin', () => (schrittOffen = false));
$('e-text').addEventListener('input', (ev) => aendern((o) => (o.t = (ev.target as HTMLTextAreaElement).value)));
$('e-groesse').addEventListener('input', (ev) => aendern((o) => (o.g = Number((ev.target as HTMLInputElement).value))));
$('e-dreh').addEventListener('input', (ev) => aendern((o) => (o.dreh = Number((ev.target as HTMLInputElement).value))));
$('e-radius').addEventListener('input', (ev) => {
  const r = Number((ev.target as HTMLInputElement).value);
  if (r >= 1 && r <= 500000) aendern((o) => (o.r = r));
});
$('e-farben').addEventListener('change', (ev) => aendern((o) => (o.farbe = (ev.target as HTMLInputElement).value)));
for (const [id, feld] of [['e-strich', 'strich'], ['e-pfeil', 'pfeil']] as const) {
  $(id).addEventListener('change', (ev) => aendern((o) => ((ev.target as HTMLInputElement).checked ? (o[feld] = true) : delete o[feld])));
}
$('e-zu').addEventListener('click', () => karte.waehlen(null));
function objektLoeschen(): void {
  const o = gewaehlt();
  if (!o) return;
  vorher();
  aktiv.objekte = aktiv.objekte.filter((x) => x.id !== o.id);
  karte.waehlen(null);
  sichern();
  legendeRendern(aktiv);
}
$('e-weg').addEventListener('click', objektLoeschen);
$('e-doppelt').addEventListener('click', () => {
  const o = gewaehlt();
  if (!o) return;
  vorher();
  // etwas nach rechts unten versetzt, unabhängig von der Zoomstufe
  const d = 60 / 2 ** aktiv.ansicht.zoom;
  const neu: Objekt = { ...structuredClone(o), id: neueId(), p: o.p.map(([a, b]): Punkt => [a - d * 0.6, b + d]) };
  aktiv.objekte.push(neu);
  karte.waehlen(neu.id);
  sichern();
});
$('e-tausch').addEventListener('click', () =>
  zeichenWaehlen((id) => {
    schrittOffen = false;
    aendern((o) => (o.z = id));
  })
);

// ---------- Auswahl der taktischen Zeichen ----------

const ZULETZT = 'tz-lagekarte-zeichen';
let zeichenFertig: (id: string) => void = () => undefined;

function zuletzt(): string[] {
  try {
    const l = JSON.parse(localStorage.getItem(ZULETZT) ?? '[]') as unknown;
    return Array.isArray(l) ? l.map(String) : [];
  } catch {
    return [];
  }
}

function zeichenRendern(): void {
  const q = $<HTMLInputElement>('z-suche').value;
  const k = $<HTMLSelectElement>('z-kategorie').value;
  const alle = k === '*' && !q.trim() ? suchen('', '').filter((z) => zuletzt().includes(z.id)).sort((a, b) => zuletzt().indexOf(a.id) - zuletzt().indexOf(b.id)) : suchen(q, k === '*' ? '' : k);
  const MAX = 160;
  $('z-raster').innerHTML = alle.slice(0, MAX).map((z) => `<button type="button" class="zeichen-knopf" data-id="${esc(z.id)}" title="${esc(`${z.n} (${kategorieName(z.k)})`)}"><span class="zeichen-klein">${zeichenSvg(z)}</span><span>${esc(z.n)}</span></button>`).join('');
  $('z-stand').textContent = !alle.length ? 'Kein Zeichen gefunden.' : alle.length > MAX ? `${MAX} von ${alle.length} Zeichen. Bitte die Suche eingrenzen.` : `${alle.length} Zeichen`;
}

function zeichenWaehlen(f: (id: string) => void): void {
  zeichenFertig = f;
  const s = $<HTMLSelectElement>('z-kategorie');
  const wahl = s.value;
  const vorhanden = zuletzt().length > 0;
  s.innerHTML = `${vorhanden ? '<option value="*">Zuletzt verwendet</option>' : ''}${kategorien().map((k) => `<option value="${esc(k)}">${esc(kategorieName(k))}</option>`).join('')}`;
  s.value = vorhanden ? '*' : wahl || (kategorien()[0] ?? '');
  $<HTMLInputElement>('z-suche').value = '';
  zeichenRendern();
  dialog('dlg-zeichen').showModal();
  $('z-suche').focus();
}
$('z-suche').addEventListener('input', zeichenRendern);
$('z-kategorie').addEventListener('change', zeichenRendern);
$('z-raster').addEventListener('click', (ev) => {
  const id = (ev.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id;
  if (!id) return;
  localStorage.setItem(ZULETZT, JSON.stringify([id, ...zuletzt().filter((x) => x !== id)].slice(0, 24)));
  dialog('dlg-zeichen').close();
  zeichenFertig(id);
});

// ---------- Leiste: Einsatz, Wetter ----------

const einsatz = $<HTMLInputElement>('f-einsatz');
einsatz.addEventListener('input', () => {
  aktiv.einsatz = einsatz.value;
  sichern();
});
const uebung = $<HTMLInputElement>('f-uebung');
uebung.addEventListener('change', () => {
  aktiv.uebung = uebung.checked;
  sichern();
});

/** Ort für das Wetter: Mitte des Einsatzraums, sonst die Kartenmitte */
function wetterOrt(): Punkt {
  const raum = aktiv.objekte.find((o) => o.art === 'raum');
  return raum ? mitte(raum.p) : aktiv.ansicht.m;
}
let wetterFuer: Punkt | null = null;

async function wetterLaden(): Promise<void> {
  const l = aktiv;
  const ort = wetterOrt();
  const w = await wetterHolen(ort);
  wetterFuer = ort;
  l.wetter = w;
  if (l === aktiv) {
    sichern(false);
    leisteRendern(aktiv);
  }
}
/** Von selbst laden: nicht bei eigener Eingabe, nicht bei geöffneten früheren Ständen, sonst alle 15 Minuten oder nach 5 km */
function wetterPruefen(): void {
  if (aktiv.eingelesen || aktiv.wetter?.quelle === 'hand' || !navigator.onLine || document.visibilityState !== 'visible') return;
  const alt = !aktiv.wetter?.zeit || Date.now() - new Date(aktiv.wetter.zeit).getTime() > 45 * 60000;
  const weit = !wetterFuer || entfernung(wetterFuer, wetterOrt()) > 5000;
  if (alt || weit) void wetterLaden().catch(() => undefined);
}
let wetterUhr = 0;
function wetterPruefenSpaeter(): void {
  clearTimeout(wetterUhr);
  wetterUhr = window.setTimeout(wetterPruefen, 4000);
}
setInterval(wetterPruefen, 15 * 60000);
window.addEventListener('online', wetterPruefenSpaeter);

$('btn-wetter').addEventListener('click', () => {
  const w = aktiv.wetter;
  $('wd-ort').textContent = w?.quelle === 'internet' ? `Messstelle ${w.ort}, gemessen ${klartext(w.zeit)}. Quelle: Deutscher Wetterdienst.` : `Ort: ${utmText(nachUtm(...wetterOrt()))} (Mitte des Einsatzraums, sonst der Karte).`;
  $<HTMLInputElement>('wd-text').value = w?.text ?? '';
  $('wd-status').textContent = '';
  dialog('dlg-wetter').showModal();
});
beiKlick('wd-laden', async () => {
  $('wd-status').textContent = 'Wird geladen …';
  try {
    await wetterLaden();
    dialog('dlg-wetter').close();
    melden(`Wetter geladen, Messstelle ${aktiv.wetter?.ort ?? ''}.`);
  } catch (e) {
    $('wd-status').textContent = `${fehlerText(e)} Das Wetter lässt sich unten von Hand eintragen.`;
  }
});
$('wd-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const text = $<HTMLInputElement>('wd-text').value.trim();
  aktiv.wetter = text ? { quelle: 'hand', text, zeit: new Date().toISOString(), ort: '' } : null;
  sichern();
  dialog('dlg-wetter').close();
});

// ---------- Schadenkonten, Memos, Termine ----------

let blattAufruf = 0;
/** Schadenkonten als vollständige Blätter untereinander im Fenster anzeigen */
async function blaetterZeigen(titel: string, konten: Schadenkonto[]): Promise<void> {
  const aufruf = ++blattAufruf;
  $('blatt-titel').textContent = titel;
  $('blatt').innerHTML = '';
  dialog('dlg-blatt').showModal();
  for (const k of konten) {
    const svg = await blattAnzeige(k);
    // inzwischen etwas anderes geöffnet
    if (aufruf !== blattAufruf) return;
    const el = document.createElement('div');
    el.innerHTML = svg;
    $('blatt').append(el);
  }
}

function kontoAktion(id: string, aktion: string): void {
  const k = aktiv.konten.find((e) => e.konto.id === id);
  if (!k) return;
  switch (aktion) {
    case 'setzen':
      karte.kontoSetzen(id);
      $('karte').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    case 'zeigen':
      if (k.pos) karte.zeigen(k.pos);
      $('karte').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    case 'blatt':
      void blaetterZeigen(`Schadenkonto ${k.konto.nr}`, [k.konto]).catch(fehler);
      return;
    case 'abnehmen':
      vorher();
      k.pos = null;
      break;
    case 'entfernen':
      vorher();
      aktiv.konten = aktiv.konten.filter((e) => e !== k);
      melden(`Schadenkonto ${k.konto.nr} entfernt. Mit „↶ Rückgängig“ kommt es zurück.`, 6000);
      break;
    default:
      return;
  }
  karte.rendern();
  sichern();
  kontenRendern(aktiv);
  legendeRendern(aktiv);
}
$('konten').addEventListener('click', (ev) => {
  const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-konto-aktion]');
  const id = b?.closest<HTMLElement>('[data-konto]')?.dataset.konto;
  if (b && id) kontoAktion(id, b.dataset.kontoAktion ?? '');
});
$('memos').addEventListener('click', (ev) => {
  const b = (ev.target as HTMLElement).closest('[data-memo-weg]');
  const id = b?.closest<HTMLElement>('[data-memo]')?.dataset.memo;
  if (!id) return;
  vorher();
  aktiv.memos = aktiv.memos.filter((m) => m.memo.id !== id);
  sichern();
  memosRendern(aktiv);
  melden('Memo entfernt. Mit „↶ Rückgängig“ kommt es zurück.', 6000);
});

$('btn-termin').addEventListener('click', () => {
  vorher();
  aktiv.termine.push({ id: neueId(), zeit: '', t: '' });
  termineRendern(aktiv);
  sichern();
  $('termine').querySelector<HTMLInputElement>('li:last-child .t-zeit')?.focus();
});
$('termine').addEventListener('input', (ev) => {
  const f = ev.target as HTMLInputElement;
  const t = aktiv.termine.find((x) => x.id === f.closest<HTMLElement>('[data-termin]')?.dataset.termin);
  if (!t) return;
  if (f.classList.contains('t-zeit')) t.zeit = f.value;
  else t.t = f.value;
  sichern();
});
$('termine').addEventListener('click', (ev) => {
  const id = (ev.target as HTMLElement).closest('[data-termin-weg]')?.closest<HTMLElement>('[data-termin]')?.dataset.termin;
  if (!id) return;
  vorher();
  aktiv.termine = aktiv.termine.filter((t) => t.id !== id);
  termineRendern(aktiv);
  sichern();
});
$('termine').addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') $('btn-termin').click();
});

// ---------- Lagen ----------

function oeffnen(l: Lage): void {
  aktiv = l;
  schritteLeeren();
  wetterFuer = null;
  localStorage.setItem(AKTIV, l.id);
  karte.setzeLage(l);
  anzeigen();
  wetterPruefenSpaeter();
}
function anzeigen(): void {
  einsatz.value = aktiv.einsatz;
  uebung.checked = aktiv.uebung;
  hintergrund.value = aktiv.hintergrund;
  alleRendern(aktiv);
}
/** Neue Lagen anlegen und die erste öffnen; eine noch leere offene Lage wird dabei ersetzt */
function anlegen(neu: Lage[]): void {
  const leer = hatInhalt(aktiv) ? null : aktiv.id;
  for (const l of neu) speicher.speichere(l);
  if (leer) speicher.loesche(leer);
  if (neu[0]) oeffnen(neu[0]);
}

const lageName = (l: Lage): string => l.einsatz.trim() || 'ohne Bezeichnung';
let loeschId = '';
function lagenRendern(): void {
  const liste = speicher.alle();
  if (!liste.some((l) => l.id === aktiv.id)) liste.unshift(aktiv);
  $('lagen').innerHTML = liste
    .map((l) => `<li class="${l.id === aktiv.id ? 'aktiv' : ''}" data-lage="${esc(l.id)}"><button class="eintrag-liste" data-auf><span class="liste-symbol${l.uebung ? ' uebung' : ''}">${l.uebung ? 'ÜB' : 'LK'}</span><span class="liste-text"><strong>${esc(lageName(l))}</strong><small>Stand ${taktisch(l.geaendert)}${l.eingelesen ? ' · eingelesen' : ''} · ${l.konten.length} Schadenkonten</small></span></button><button class="knopf klein gefahr" data-weg>Löschen</button></li>`)
    .join('');
}
$('btn-lagen').addEventListener('click', () => {
  lagenRendern();
  dialog('dlg-lagen').showModal();
});
$('lagen').addEventListener('click', (ev) => {
  const el = ev.target as HTMLElement;
  const id = el.closest<HTMLElement>('[data-lage]')?.dataset.lage;
  if (!id) return;
  if (el.closest('[data-weg]')) {
    loeschId = id;
    $('loeschen-name').textContent = lageName(id === aktiv.id ? aktiv : (speicher.hole(id) ?? aktiv));
    dialog('dlg-loeschen').showModal();
    return;
  }
  dialog('dlg-lagen').close();
  const l = id === aktiv.id ? null : speicher.hole(id);
  if (l) oeffnen(l);
});
$('loeschen-abbrechen').addEventListener('click', () => dialog('dlg-loeschen').close());
$('loeschen-ok').addEventListener('click', () => {
  speicher.loesche(loeschId);
  dialog('dlg-loeschen').close();
  if (loeschId === aktiv.id) oeffnen(speicher.alle()[0] ?? leereLage());
  lagenRendern();
});
$('btn-neu').addEventListener('click', () => {
  const l = leereLage();
  // die neue Lage beginnt dort, wo die Karte gerade steht
  l.ansicht = structuredClone(aktiv.ansicht);
  l.hintergrund = aktiv.hintergrund;
  dialog('dlg-lagen').close();
  anlegen([l]);
  einsatz.focus();
});
beiKlick('btn-sichern', () => {
  const liste = speicher.alle().filter(hatInhalt);
  if (!liste.length) throw new Error('Es gibt noch keine Lage mit Inhalt.');
  herunterladen(new Blob([dateiInhalt(liste)], { type: 'application/json' }), `Lagekarten_Sicherung_${taktisch(new Date())}.json`);
});
// dieselbe Lage in einem anderen Tab geändert
window.addEventListener('storage', (ev) => {
  if (ev.key !== speicher.schluesselZu(aktiv.id) || !ev.newValue) return;
  const l = speicher.hole(aktiv.id);
  // reine Ansichtsänderungen des anderen Tabs nicht übernehmen
  if (!l || l.geaendert <= aktiv.geaendert) return;
  l.ansicht = aktiv.ansicht;
  aktiv = l;
  schritteLeeren();
  karte.setzeLage(l);
  anzeigen();
});

// ---------- Übernehmen ----------

/** Übernimmt einen Fund in die offene Lage bzw. legt eingelesene Lagekarten zusätzlich an */
function uebernahme(f: Fund): string {
  if (f.art === 'lagekarte') {
    const neu = f.lagen.map((l): Lage => ({ ...l, id: neueId(), eingelesen: true }));
    anlegen(neu);
    return `${bezeichnung(f)} eingelesen und geöffnet, Stand ${taktisch(neu[0]?.geaendert ?? '')}.`;
  }
  const fremd = einsatzVon(f);
  const text = uebernehmen(aktiv, f);
  let hinweis = '';
  if (fremd && !aktiv.einsatz.trim()) aktiv.einsatz = fremd;
  else if (fremd && fremd !== aktiv.einsatz.trim()) hinweis = ` Achtung: Die Daten gehören laut App zum Einsatz „${fremd}“.`;
  // ein Schritt zurück würde sonst Übernommenes wieder verwerfen
  schritteLeeren();
  sichern();
  karte.waehlen(null);
  anzeigen();
  return text + hinweis;
}

// Einlesen: Datei, Bild, Kamera, Link
const sammler = new CodeSammler();
const eiStatus = (t: string, art: 'ok' | 'fehler' | '' = ''): void => {
  $('ei-status').textContent = t;
  $('ei-status').className = `qrl-status${art ? ` ${art}` : ''}`;
};
function eiErledigt(text: string): void {
  eiStatus(`✓ ${text}`, 'ok');
  const li = document.createElement('li');
  li.textContent = text;
  $('ei-liste').prepend(li);
}
let letzterCode = '';
function codeVerarbeiten(text: string, kamera = false): void {
  // die Kamera meldet denselben Code mehrmals in der Sekunde
  if (kamera && text === letzterCode) return;
  letzterCode = text;
  try {
    const r = sammler.lesen(text);
    if (r.fund) eiErledigt(uebernahme(r.fund));
    else eiStatus(`Teil ${r.vorhanden} von ${r.n} gelesen. Bitte die übrigen Codes einlesen.`);
  } catch (e) {
    eiStatus(fehlerText(e), 'fehler');
  }
}
const kamera = new KameraLeser($<HTMLVideoElement>('ei-video'), (t) => codeVerarbeiten(t, true));
function kameraAus(): void {
  kamera.stoppen();
  $('ei-kamera').hidden = true;
  $('ei-kamera-btn').textContent = '📷 Kamera starten';
}
$('ei-kamera-btn').hidden = !kameraVerfuegbar();
$('ei-kamera-btn').addEventListener('click', () => {
  if (!$('ei-kamera').hidden) return kameraAus();
  letzterCode = '';
  $('ei-kamera').hidden = false;
  $('ei-kamera-btn').textContent = '■ Kamera stoppen';
  eiStatus('Kamera wird gestartet …');
  kamera.starten().then(
    () => ($('ei-kamera').hidden ? kamera.stoppen() : eiStatus('QR-Code vor die Kamera halten, bei mehreren Codes alle nacheinander.')),
    (e: unknown) => {
      kameraAus();
      eiStatus((e as Error | null)?.name === 'NotAllowedError' ? 'Der Zugriff auf die Kamera ist nicht erlaubt. Bitte im Browser freigeben oder eine Datei wählen.' : 'Die Kamera lässt sich nicht starten. Bitte eine Datei oder ein Bild wählen.', 'fehler');
    }
  );
});
$('btn-einlesen').addEventListener('click', () => {
  eiStatus('');
  $('ei-liste').innerHTML = '';
  dialog('dlg-einlesen').showModal();
});
$('ei-schliessen').addEventListener('click', () => dialog('dlg-einlesen').close());
dialog('dlg-einlesen').addEventListener('close', kameraAus);

async function dateienEinlesen(dateien: File[]): Promise<void> {
  for (const d of dateien) {
    try {
      if (d.type.startsWith('image/')) {
        const t = await codeAusDatei(d);
        if (!t) throw new Error('Auf dem Bild ist kein QR-Code zu erkennen.');
        codeVerarbeiten(t);
      } else {
        if (d.size > 60 * 1024 * 1024) throw new Error('Die Datei ist zu groß.');
        eiErledigt(uebernahme(await ausBytes(new Uint8Array(await d.arrayBuffer()))));
      }
    } catch (e) {
      eiStatus(`${d.name}: ${fehlerText(e)}`, 'fehler');
    }
  }
}
$('ei-datei').addEventListener('change', (ev) => {
  const f = ev.target as HTMLInputElement;
  const dateien = [...(f.files ?? [])];
  f.value = '';
  void dateienEinlesen(dateien);
});
let tippen = 0;
$('ei-text').addEventListener('input', (ev) => {
  const f = ev.target as HTMLInputElement;
  clearTimeout(tippen);
  // Handscanner liefern den ganzen Code auf einmal, oft ohne Eingabetaste
  tippen = window.setTimeout(() => {
    const t = f.value.trim();
    if (!t) return;
    f.value = '';
    codeVerarbeiten(t);
  }, 500);
});
// Dateien auf die Seite ziehen
document.addEventListener('dragover', (ev) => ev.dataTransfer?.types.includes('Files') && ev.preventDefault());
document.addEventListener('drop', (ev) => {
  const dateien = [...(ev.dataTransfer?.files ?? [])];
  if (!dateien.length) return;
  ev.preventDefault();
  if (!dialog('dlg-einlesen').open) $('btn-einlesen').click();
  void dateienEinlesen(dateien);
});

// ---------- Posteingang: Übergaben von verbundenen Geräten ----------

const TITEL = document.title;
const postKanal = 'BroadcastChannel' in window ? new BroadcastChannel('tz-lagekarte-posteingang') : null;
let verwerfen = '';

async function sha256(b: Uint8Array): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>)), (x) => x.toString(16).padStart(2, '0')).join('');
}
/** Legt eine Übergabe ab. Erst danach bekommt das andere Gerät die Bestätigung. */
async function postAnnehmen(d: Dokument, g: Geraet): Promise<string> {
  const titel = bezeichnung(await ausUebergabe(d.pdf, d.app));
  const h = await sha256(d.pdf);
  const schonDa = await posteingang.hole(h);
  if (!schonDa) {
    await posteingang.ablegen({ h, quelle: d.app, titel, geraet: g.name, zeit: new Date().toISOString(), pdf: new Blob([d.pdf as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }) });
    postKanal?.postMessage('neu');
    await postRendern();
    melden(`Posteingang: ${titel} von „${g.name}“`, 10000);
    if (document.visibilityState !== 'visible') document.title = `(!) ${titel} – ${TITEL}`;
  }
  return `${titel} liegt ${schonDa ? 'bereits ' : ''}im Posteingang der Lagekarte${aktiv.einsatz.trim() ? ` „${aktiv.einsatz.trim()}“` : ''}.`;
}
async function postRendern(): Promise<void> {
  const post = await posteingang.alle();
  $('post').hidden = !post.length;
  $('post-zahl').textContent = String(post.length);
  $('btn-post-alle').hidden = post.length < 2;
  $('post-liste').innerHTML = post
    .map((p) => `<li data-h="${esc(p.h)}"><span class="post-text"><strong>${esc(p.titel)}</strong><small>${taktisch(p.zeit)} · von ${esc(p.geraet)}</small></span><span class="aktionen"><button class="knopf primaer" data-post="uebernehmen">Übernehmen</button><button class="knopf" data-post="ansehen">${p.quelle === 'schadenkonten' ? 'Blätter ansehen' : 'PDF ansehen'}</button><button class="knopf gefahr" data-post="verwerfen">Verwerfen</button></span></li>`)
    .join('');
}
async function postUebernehmen(p: posteingang.Post): Promise<string> {
  const text = uebernahme(await ausUebergabe(new Uint8Array(await p.pdf.arrayBuffer()), p.quelle));
  await posteingang.entfernen(p.h);
  postKanal?.postMessage('neu');
  return text;
}
$('post-liste').addEventListener('click', (ev) => {
  const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-post]');
  const h = b?.closest<HTMLElement>('[data-h]')?.dataset.h;
  if (!b || !h) return;
  void mitKnopf(b, async () => {
    const p = await posteingang.hole(h);
    if (!p) return postRendern();
    if (b.dataset.post === 'uebernehmen') {
      melden(await postUebernehmen(p), 8000);
      await postRendern();
    } else if (b.dataset.post === 'ansehen' && p.quelle === 'schadenkonten') {
      // Schadenkonten kommen als Daten (Sicherungsformat), nicht als PDF: die Blätter zeichnet die App selbst
      const f = await ausUebergabe(new Uint8Array(await p.pdf.arrayBuffer()), p.quelle);
      if (f.art === 'schadenkonten') await blaetterZeigen(p.titel, [...f.konten].sort(nachNummer));
    } else if (b.dataset.post === 'ansehen') {
      const url = URL.createObjectURL(p.pdf);
      if (!window.open(url, '_blank')) herunterladen(p.pdf, `${p.titel}.pdf`);
      setTimeout(() => URL.revokeObjectURL(url), 120_000);
    } else {
      verwerfen = h;
      $('vw-name').textContent = p.titel;
      dialog('dlg-verwerfen').showModal();
    }
  });
});
beiKlick('btn-post-alle', async () => {
  const texte: string[] = [];
  for (const p of await posteingang.alle()) texte.push(await postUebernehmen(p));
  await postRendern();
  melden(texte.join(' '), 10000);
});
$('vw-abbrechen').addEventListener('click', () => dialog('dlg-verwerfen').close());
beiKlick('vw-ok', async () => {
  dialog('dlg-verwerfen').close();
  await posteingang.entfernen(verwerfen);
  postKanal?.postMessage('neu');
  await postRendern();
});
if (postKanal) postKanal.onmessage = () => void postRendern().catch(() => undefined);

// ---------- Übergabe auf demselben Gerät ----------

/** Neu geöffneter Tab (#memo-empfang, #schadenkonten-empfang …): beim Absender melden und die PDF annehmen */
function uebergabeEmpfangen(quelle: QuelleApp): void {
  const absender = window.opener as Window | null;
  if (!absender) {
    melden(`Die App „${APP_NAME[quelle]}“ ist nicht mehr erreichbar. Bitte dort noch einmal übergeben.`, 8000);
    return;
  }
  let erledigt = false;
  window.addEventListener('message', (ev: MessageEvent) => {
    if (erledigt || ev.source !== absender || !herkunftErlaubt(ev.origin)) return;
    const d = ev.data as { art?: string; pdf?: unknown } | null;
    if (NACHRICHT[d?.art ?? ''] !== quelle || !d || !(d.pdf instanceof Uint8Array || d.pdf instanceof ArrayBuffer)) return;
    erledigt = true;
    const antwort = (ok: boolean, text: string): void => {
      melden(text, 10000);
      absender.postMessage({ art: 'tz-lagekarte-ergebnis', ok, text }, ev.origin);
    };
    ausUebergabe(d.pdf instanceof Uint8Array ? d.pdf : new Uint8Array(d.pdf), quelle).then((f) => antwort(true, uebernahme(f))).catch((e: unknown) => antwort(false, fehlerText(e)));
  });
  // Bereitschaft melden; die Daten kommen nur von der jeweiligen App (Prüfung oben)
  absender.postMessage({ art: 'tz-lagekarte-bereit' }, '*');
}

/** Schon offener Tab: über die Brücke (bruecke.html) und BroadcastChannel erreichbar sein */
function tabBereit(): void {
  if (!('BroadcastChannel' in window)) return;
  const tab = neueId();
  let zuletztVorn = document.hasFocus() ? Date.now() : 0;
  const kanal = new BroadcastChannel(KANAL);
  const da = (): void => kanal.postMessage({ art: 'da', tab, einsatz: aktiv.einsatz, aktiv: zuletztVorn, sichtbar: document.visibilityState === 'visible' } satisfies KanalNachricht);
  kanal.onmessage = (ev: MessageEvent<KanalNachricht>) => {
    const n = ev.data;
    if (n?.art === 'frage') da();
    if (n?.art !== 'uebergabe' || n.an !== tab || !(n.pdf instanceof Uint8Array)) return;
    const antwort = (ok: boolean, text: string): void => {
      melden(text, 10000);
      if (ok && document.visibilityState !== 'visible') document.title = `(!) ${APP_NAME[n.quelle]} – ${TITEL}`;
      kanal.postMessage({ art: 'ergebnis', id: n.id, ok, text } satisfies KanalNachricht);
    };
    ausUebergabe(n.pdf, n.quelle).then((f) => antwort(true, uebernahme(f))).catch((e: unknown) => antwort(false, fehlerText(e)));
  };
  const vorne = (): void => {
    zuletztVorn = Date.now();
    document.title = TITEL;
    da();
  };
  window.addEventListener('focus', vorne);
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? vorne() : da()));
  window.addEventListener('pagehide', () => kanal.postMessage({ art: 'weg', tab } satisfies KanalNachricht));
  da();
}

/** Link hinter „#“: Übergabe aus einer App oder Daten aus einem Link */
function adresseAuswerten(): void {
  const hash = location.hash;
  const quelle = /^#([a-z]+)-empfang$/.exec(hash)?.[1];
  if (!quelle && !/^#[mskbq]=/.test(hash)) return;
  history.replaceState(null, '', location.pathname + location.search);
  if (istQuelle(quelle)) uebergabeEmpfangen(quelle);
  else if (!quelle) {
    $('btn-einlesen').click();
    codeVerarbeiten(hash);
  }
}

// ---------- PDF und Einsatztagebuch ----------

async function pdfFertig(): Promise<{ name: string; bytes: Uint8Array; fehlend: number; seiten: number }> {
  if (!hatInhalt(aktiv)) throw new Error('Die Lagekarte ist noch leer.');
  const r = await pdfErzeugen(aktiv, karte.groesse, karte.folieAn);
  return { name: dateiName(aktiv, '.pdf'), ...r };
}
const kartenHinweis = (fehlend: number): string => (fehlend ? ` Achtung: Das Kartenbild ist unvollständig, ${fehlend} Kartenteile ließen sich nicht laden (Internetverbindung?).` : '');

beiKlick('btn-pdf', async () => {
  melden('PDF wird erzeugt …', 60000);
  const r = await pdfFertig();
  herunterladen(new Blob([r.bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), r.name);
  melden(`PDF gespeichert: Lagekarte in DIN A3${r.seiten > 1 ? ` und ${r.seiten - 1} Schadenkonto-${r.seiten === 2 ? 'Blatt' : 'Blätter'} in DIN A4` : ''}.${kartenHinweis(r.fehlend)}`, 8000);
});

const btnEtb = $<HTMLButtonElement>('btn-etb');
const bruecke = new EtbBruecke(() => {
  const e = bruecke.tabs[0]?.einsatz;
  btnEtb.title = bruecke.vorhanden ? `Einsatztagebuch ist bereits geöffnet${e ? ` („${e}“)` : ''}. Der Stand geht in diesen Tab.` : 'Öffnet das Einsatztagebuch in einem neuen Tab.';
});
async function etbUebergeben(aufDiesemGeraet = false): Promise<void> {
  if (!hatInhalt(aktiv)) throw new Error('Die Lagekarte ist noch leer.');
  let hinweis = '';
  const pdf = async (): Promise<{ name: string; bytes: Uint8Array }> => {
    const r = await pdfFertig();
    hinweis = kartenHinweis(r.fehlend);
    return r;
  };
  if (anderesGeraet.gekoppelt && !aufDiesemGeraet) {
    await anderesGeraet.uebergeben(async () => (await pdf()).bytes);
    if (hinweis) melden(hinweis.trim(), 10000);
    return;
  }
  if (bruecke.vorhanden) {
    melden('Stand der Lagekarte wird an das geöffnete Einsatztagebuch übergeben …', 60000);
    const r = await bruecke.senden((await pdf()).bytes);
    if (r) melden(`${r.ok ? '✓' : '⚠'} ${r.text}${r.ok ? ' Das Einsatztagebuch ist bereits in einem Tab geöffnet, bitte dorthin wechseln.' : ''}${hinweis}`, 10000);
    else melden('Das Einsatztagebuch ist nicht mehr geöffnet. Bitte noch einmal „→ An ETB übergeben“ tippen, es öffnet sich dann neu.', 8000);
    return;
  }
  // Fenster direkt im Klick öffnen, sonst blockiert der Browser das Pop-up
  const w = window.open(`${ETB_ADRESSE}#lagekarte-empfang`, ETB_FENSTER);
  if (!w) throw new Error('Das Einsatztagebuch konnte nicht geöffnet werden (Pop-up blockiert?). Alternativ die PDF speichern und im ETB über „📎 Anlage“ anhängen.');
  melden('Einsatztagebuch wird geöffnet …', 60000);
  const r = await anEtbUebergeben(w, pdf(), 120000);
  melden(`${r.ok ? '✓' : '⚠'} ${r.text}${hinweis}`, 10000);
}
const anderesGeraet = etbGeraet({ app: 'lagekarte', melden, lokal: () => void mitKnopf(btnEtb, () => etbUebergeben(true)) });
beiKlick('btn-etb', () => etbUebergeben());

// ---------- Start ----------

async function start(): Promise<void> {
  await zeichenLaden();
  karteAnlegen();
  anzeigen();
  karte.werkzeugSetzen('auswahl');
  tabBereit();
  geraeteVerbinden({ einsatz: () => aktiv.einsatz, dokument: postAnnehmen, melden });
  void postRendern().catch(() => undefined);
  adresseAuswerten();
  window.addEventListener('hashchange', adresseAuswerten);
  wetterPruefen();
}
start().catch((e: unknown) => fehler(new Error(`Die Lagekarte lässt sich nicht starten: ${fehlerText(e)}`)));

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => undefined);
}
