// Brücke für die Apps „Schadenkonten“, „Memo“, „Kräfteübersicht“ und „Führungsharke“, nachgebildet nach tz-app-einsatztagebuch.
//
// Jede dieser Apps lädt diese Seite unsichtbar als iframe. Über BroadcastChannel erreicht sie von hier aus alle geöffneten
// Lagekarte-Tabs derselben Adresse. So geht eine Übergabe an eine bereits geöffnete Lagekarte, statt jedes Mal einen neuen Tab zu öffnen.
//
// Nachrichten der App (postMessage an dieses iframe):
//   { art: 'tz-lagekarte-suchen' } → Antwort { art: 'tz-lagekarte-tabs', tabs: [{ einsatz, aktiv }] }
//   { art: 'tz-schadenkonten' | 'tz-memo' | 'tz-kraefteuebersicht' | 'tz-fuehrungsharke', pdf } → Antwort { art: 'tz-lagekarte-ergebnis', ok, text } oder { art: 'tz-lagekarte-keiner' }
// Ändert sich die Zahl der offenen Tabs, schickt die Brücke von sich aus { art: 'tz-lagekarte-tabs', … }.

import { KANAL, NACHRICHT, herkunftErlaubt, tabWaehlen, type KanalNachricht, type TabInfo } from './kanal';
import type { QuelleApp } from './kopplung';

const tabs = new Map<string, TabInfo & { gesehen: number }>();
let eltern: string | null = null;

function melden(nachricht: unknown): void {
  if (eltern) window.parent.postMessage(nachricht, eltern);
}

function tabsMelden(): void {
  melden({ art: 'tz-lagekarte-tabs', tabs: [...tabs.values()].map((t) => ({ einsatz: t.einsatz, aktiv: t.aktiv })) });
}

if (window.parent !== window && 'BroadcastChannel' in window) {
  const kanal = new BroadcastChannel(KANAL);
  const offen = new Map<string, (n: { ok: boolean; text: string }) => void>();

  kanal.onmessage = (ev: MessageEvent<KanalNachricht>) => {
    const n = ev.data;
    if (n?.art === 'da') {
      const neu = !tabs.has(n.tab);
      tabs.set(n.tab, { tab: n.tab, einsatz: n.einsatz, aktiv: n.aktiv, sichtbar: n.sichtbar, gesehen: Date.now() });
      if (neu) tabsMelden();
    } else if (n?.art === 'weg') {
      if (tabs.delete(n.tab)) tabsMelden();
    } else if (n?.art === 'ergebnis') {
      offen.get(n.id)?.({ ok: n.ok, text: n.text });
      offen.delete(n.id);
    }
  };

  /** Fragt alle Tabs ab; wartet kurz auf Antworten. */
  async function suchen(): Promise<void> {
    const vorher = Date.now();
    kanal.postMessage({ art: 'frage' } satisfies KanalNachricht);
    await new Promise((ok) => setTimeout(ok, 300));
    for (const [k, t] of tabs) if (t.gesehen < vorher) tabs.delete(k);
  }

  async function zustellen(pdf: Uint8Array, quelle: QuelleApp): Promise<void> {
    await suchen();
    const ziel = tabWaehlen([...tabs.values()]);
    if (!ziel) {
      melden({ art: 'tz-lagekarte-keiner' });
      tabsMelden();
      return;
    }
    const id = Math.random().toString(36).slice(2);
    const antwort = new Promise<{ ok: boolean; text: string } | null>((ok) => {
      offen.set(id, ok);
      setTimeout(() => ok(null), 6000);
    });
    kanal.postMessage({ art: 'uebergabe', an: ziel.tab, id, pdf, quelle } satisfies KanalNachricht);
    const r = await antwort;
    offen.delete(id);
    if (r) melden({ art: 'tz-lagekarte-ergebnis', ok: r.ok, text: r.text });
    else {
      tabs.delete(ziel.tab);
      melden({ art: 'tz-lagekarte-keiner' });
      tabsMelden();
    }
  }

  window.addEventListener('message', (ev: MessageEvent) => {
    if (ev.source !== window.parent || !herkunftErlaubt(ev.origin)) return;
    eltern = ev.origin;
    const d = ev.data as { art?: string; pdf?: unknown } | null;
    if (d?.art === 'tz-lagekarte-suchen') void suchen().then(tabsMelden);
    const quelle = NACHRICHT[d?.art ?? ''];
    if (d && quelle && (d.pdf instanceof Uint8Array || d.pdf instanceof ArrayBuffer)) {
      void zustellen(d.pdf instanceof Uint8Array ? d.pdf : new Uint8Array(d.pdf), quelle);
    }
  });
  // Bereitschaft melden – ohne Daten, daher an jede Adresse
  window.parent.postMessage({ art: 'tz-lagekarte-bruecke-bereit' }, '*');
}
