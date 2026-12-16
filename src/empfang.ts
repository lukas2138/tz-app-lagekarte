// „Geräte verbinden“ in der Lagekarte, nachgebildet nach tz-app-einsatztagebuch: Code anzeigen, Anfrage zulassen, verbundene Geräte verwalten.
// „Ohne Internet koppeln“: Code des anderen Geräts einlesen, Antwort anzeigen.
// Die Verbindung selbst steckt in kopplung.ts; was mit einer Übergabe geschieht, entscheidet main.ts.

import { APP_NAME, CodeAngebot, LagekarteEmpfang, codeAnzeige, istQuelle, zufall, type Anfrage, type Dokument, type Geraet } from './kopplung';
import { CodeEingabe, codeZeigen } from './codeaustausch';
import { ANTWORT_FRIST_MS, antwortErstellen, type OfflineLeitung } from './offline';
import { taktisch } from './zeit';

const SCHLUESSEL = 'tz-lagekarte-geraete';

interface Ablage {
  /** feste Kennung dieser Lagekarte beim Vermittlungsdienst */
  karte: string;
  geraete: Geraet[];
}

function ablage(): Ablage {
  try {
    const o = JSON.parse(localStorage.getItem(SCHLUESSEL) ?? 'null') as Partial<Ablage> | null;
    if (o && typeof o.karte === 'string' && Array.isArray(o.geraete)) {
      return { karte: o.karte, geraete: o.geraete.filter((g) => g && typeof g.id === 'string' && typeof g.schluessel === 'string' && istQuelle(g.app)) };
    }
  } catch {
    /* beschädigt → neu anlegen */
  }
  const neu: Ablage = { karte: zufall(12), geraete: [] };
  localStorage.setItem(SCHLUESSEL, JSON.stringify(neu));
  return neu;
}
const ablegen = (a: Ablage): void => localStorage.setItem(SCHLUESSEL, JSON.stringify(a));

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export function geraeteVerbinden(o: {
  einsatz: () => string;
  dokument: (d: Dokument, g: Geraet) => Promise<string>;
  melden: (text: string, dauer?: number) => void;
}): void {
  const dlg = $<HTMLDialogElement>('dlg-geraete');
  let angebot: CodeAngebot | null = null;
  let lauf = 0;
  let anfrage: Anfrage | null = null;

  const status = (text: string, art: 'ok' | 'fehler' | '' = ''): void => {
    const s = $('gv-status');
    s.textContent = text;
    s.className = 'qrl-status' + (art ? ' ' + art : '');
  };

  const empfang = new LagekarteEmpfang({
    karte: ablage().karte,
    geraet: (id) => ablage().geraete.find((g) => g.id === id),
    einsatz: o.einsatz,
    dokument: o.dokument,
    geaendert: () => listeRendern(),
  });

  // Nur ein Tab hält die Verbindung; wird er geschlossen, übernimmt der nächste offene Tab.
  let haelt = false;
  function verbindungHalten(): void {
    if (haelt) {
      if (ablage().geraete.length) empfang.start();
      else empfang.stop();
    }
    listeRendern();
  }
  const uebernehmen = (): void => {
    haelt = true;
    verbindungHalten();
  };
  if (navigator.locks) void navigator.locks.request('tz-lagekarte-geraete', () => (uebernehmen(), new Promise<never>(() => undefined)));
  else uebernehmen();
  // Beim Schließen sofort abmelden, damit andere Geräte nicht erst auf eine Zeitüberschreitung warten
  window.addEventListener('pagehide', () => empfang.stop());
  window.addEventListener('pageshow', (ev) => ev.persisted && verbindungHalten());
  window.addEventListener('storage', (ev) => {
    if (ev.key !== SCHLUESSEL) return;
    const da = new Set(ablage().geraete.map((g) => g.id));
    const vorher = (ev.oldValue ? (JSON.parse(ev.oldValue) as Ablage).geraete : []).map((g) => g.id);
    for (const id of vorher) if (!da.has(id)) empfang.trennen(id);
    verbindungHalten();
  });

  function listeRendern(): void {
    const gespeichert = ablage().geraete;
    const direkt = empfang.ohneInternet;
    const geraete = [...direkt, ...gespeichert];
    const verbunden = geraete.filter((g) => empfang.verbunden(g.id)).length;
    const knopf = $('btn-geraete');
    knopf.classList.toggle('verbunden', verbunden > 0);
    knopf.setAttribute('aria-label', `Geräte verbinden${geraete.length ? ` – ${verbunden} von ${geraete.length} verbunden` : ''}`);
    $('geraete-zahl').textContent = (haelt && geraete.length) || direkt.length ? `${verbunden}/${geraete.length}` : '';
    $('gv-tab').hidden = haelt || !gespeichert.length;
    $('gv-netz').hidden = !haelt || !gespeichert.length || empfang.erreichbar;
    const ul = $('gv-liste');
    ul.innerHTML = '';
    if (!geraete.length) ul.innerHTML = '<li class="leer">Noch keine Geräte verbunden.</li>';
    for (const g of geraete) {
      const an = empfang.verbunden(g.id);
      const li = document.createElement('li');
      const text = document.createElement('span');
      const name = document.createElement('strong');
      name.textContent = g.name;
      const klein = document.createElement('small');
      klein.textContent = `App ${APP_NAME[g.app]} · seit ${taktisch(g.seit)}${direkt.includes(g) ? ' · ohne Internet' : ''}${haelt || an ? (an ? ' · verbunden' : ' · nicht verbunden') : ''}`;
      text.append(name, klein);
      const weg = document.createElement('button');
      weg.className = 'knopf klein gefahr';
      weg.textContent = 'Entfernen';
      weg.addEventListener('click', () => {
        const a = ablage();
        a.geraete = a.geraete.filter((x) => x.id !== g.id);
        ablegen(a);
        empfang.trennen(g.id);
        verbindungHalten();
      });
      li.className = an ? 'an' : '';
      li.append(text, weg);
      ul.append(li);
    }
  }

  function anfrageZeigen(a: Anfrage | null): void {
    anfrage = a;
    $('gv-anfrage').hidden = !a;
    $('gv-code-feld').hidden = !!a;
    if (!a) return;
    $('gv-anfrage-name').textContent = a.name;
    $('gv-anfrage-app').textContent = APP_NAME[a.app];
    status('');
    $('gv-zulassen').focus();
  }

  function codeVorbei(text: string, art: 'fehler' | '' = ''): void {
    angebot = null;
    anfrageZeigen(null);
    $('gv-code').textContent = '––– – –––';
    $('gv-rest').textContent = '';
    status(text, art);
  }

  async function neuerCode(): Promise<void> {
    const n = ++lauf;
    angebot?.beenden();
    codeVorbei('Code wird angefordert …');
    try {
      const a = await CodeAngebot.erstellen({
        karte: ablage().karte,
        einsatz: o.einsatz,
        anfrage: (x) => {
          anfrageZeigen(x);
          if (!x && angebot) status('Das andere Gerät hat abgebrochen. Der Code gilt weiter.');
        },
        gekoppelt: (g) => {
          const b = ablage();
          b.geraete.push(g);
          ablegen(b);
          codeVorbei(`✓ „${g.name}“ ist verbunden. Für ein weiteres Gerät „Neuer Code“ tippen.`);
          $('gv-status').classList.add('ok');
          verbindungHalten();
        },
        vorbei: (grund) =>
          codeVorbei(
            {
              abgelaufen: 'Der Code ist abgelaufen. „Neuer Code“ tippen.',
              abgelehnt: 'Abgelehnt. Der Code gilt nicht mehr – „Neuer Code“ tippen.',
              getrennt: 'Die Verbindung zum Vermittlungsdienst wurde unterbrochen. „Neuer Code“ tippen.',
            }[grund],
            grund === 'getrennt' ? 'fehler' : ''
          ),
      });
      if (n !== lauf || !dlg.open) {
        a.beenden();
        return;
      }
      angebot = a;
      $('gv-code').textContent = codeAnzeige(a.code);
      status('Warte auf das andere Gerät …');
      restZeigen();
    } catch (e) {
      if (n === lauf) status(e instanceof Error ? e.message : String(e), 'fehler');
    }
  }

  function restZeigen(): void {
    if (!angebot) return;
    const s = Math.max(0, Math.round((angebot.ende - Date.now()) / 1000));
    $('gv-rest').textContent = `gültig noch ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`;
  }
  setInterval(restZeigen, 1000);

  $('btn-geraete').addEventListener('click', () => {
    listeRendern();
    dlg.showModal();
    void neuerCode();
  });
  dlg.addEventListener('close', () => {
    lauf++;
    angebot?.beenden();
    angebot = null;
    anfrageZeigen(null);
  });
  $('gv-neu').addEventListener('click', () => void neuerCode());
  $('gv-zulassen').addEventListener('click', () => {
    const name = anfrage?.name;
    anfrage?.zulassen();
    if (name) o.melden(`„${name}“ ist verbunden.`);
  });
  $('gv-ablehnen').addEventListener('click', () => anfrage?.ablehnen());
  $('gv-schliessen').addEventListener('click', () => dlg.close());
  // ---------- Ohne Internet ----------
  const dlgOffline = $<HTMLDialogElement>('dlg-offline');
  let warten: { leitung: OfflineLeitung; ende: number } | null = null;

  const ergebnis = (text: string, art: 'ok' | 'fehler' | '' = ''): void => {
    const s = $('of-ergebnis');
    s.textContent = text;
    s.className = 'qrl-status' + (art ? ' ' + art : '');
  };
  /** zurück zu Schritt 1; eine noch nicht zustande gekommene Verbindung wird verworfen */
  function offlineNeu(): void {
    const w = warten;
    warten = null;
    w?.leitung.close();
    $('of-schritt-lesen').hidden = false;
    $('of-schritt-zeigen').hidden = true;
    eingabe.leeren();
    ergebnis('');
  }
  const eingabe = new CodeEingabe(async (code) => {
    const a = await antwortErstellen(code);
    eingabe.leeren();
    const w = { leitung: a.leitung, ende: Date.now() + ANTWORT_FRIST_MS };
    warten = w;
    a.leitung.on('open', () => {
      if (warten !== w) return;
      warten = null;
      empfang.direktAnnehmen(a.leitung, { id: zufall(8), name: a.name, app: a.app, schluessel: '', seit: new Date().toISOString() });
      offlineNeu();
      ergebnis(`✓ „${a.name}“ ist verbunden. Für ein weiteres Gerät den nächsten Code einlesen.`, 'ok');
      o.melden(`„${a.name}“ ist verbunden.`);
    });
    $('of-name').textContent = a.name;
    $('of-app').textContent = APP_NAME[a.app];
    codeZeigen(a.code, `Kopplung 2 Antwort an ${a.name}.txt`, `Antwort der Lagekarte an „${a.name}“. In der App ${APP_NAME[a.app]} unter „Ohne Internet koppeln“ bei Schritt 2 einlesen.`);
    $('of-schritt-lesen').hidden = true;
    $('of-schritt-zeigen').hidden = false;
    ergebnis('');
    fristZeigen();
  });
  function fristZeigen(): void {
    if (!warten) return;
    const s = Math.round((warten.ende - Date.now()) / 1000);
    if (s <= 0) {
      offlineNeu();
      ergebnis('Die Antwort wurde nicht rechtzeitig eingelesen. Bitte den Code des anderen Geräts noch einmal einlesen.', 'fehler');
      return;
    }
    $('of-frist').textContent = `einlesen innerhalb von ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`;
  }
  setInterval(fristZeigen, 1000);

  $('gv-offline').addEventListener('click', () => {
    dlg.close();
    if (!warten) offlineNeu();
    dlgOffline.showModal();
  });
  $('of-neu').addEventListener('click', offlineNeu);
  $('of-schliessen').addEventListener('click', () => dlgOffline.close());
  // Die Antwort gilt weiter, auch wenn das Fenster zwischendurch geschlossen wird
  dlgOffline.addEventListener('close', () => eingabe.stoppen());
  window.addEventListener('beforeunload', (ev) => {
    if (empfang.ohneInternet.length) ev.preventDefault();
  });

  listeRendern();
}
