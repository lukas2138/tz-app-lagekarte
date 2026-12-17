# Regeln für Änderungen an tz-app-lagekarte

## Anleitung immer mitpflegen (verbindlich)

`anleitung.html` beschreibt die Nutzung und alle Möglichkeiten der App. **Bei jeder Änderung** an Funktionen, Bedienung, Beschriftungen, Formaten,
PDF-Ausgabe, Übernahme, Übergabe, Grenzen oder Verhalten **wird `anleitung.html` im selben Commit angepasst**. Danach `README.md` auf Stimmigkeit prüfen.
`test/anleitung.test.ts` prüft, dass jeder Knopf der App in der Anleitung vorkommt. Ausnahme: rein interne Änderungen ohne sichtbare Auswirkung.

## Weitere Arbeitsweise

- Vom Nutzer im Chat genannte Issues als GitHub-Issue im Repo anlegen und mit `Fixes #n` im Commit schließen.
- Sprache in Oberfläche, Anleitung, Commits und Issues: Deutsch. `npm run build` muss vor dem Push durchlaufen.
- Kopfzeile, Knöpfe, Dialoge und Darstellung hell/dunkel wie in den anderen tz-app-* Apps.

## Vom Nutzer entschieden

- Layout nach seinem Bild, Variante A: blaue Leiste; links hellgrau mit weißen Kästen für Führungsharke und Kräfteübersicht; Mitte Detailkarte mit Folie; rechts hellgrau
  Schadenkonten; unten Memo (gelb, je Memo ein weißer Kasten), „Wichtig / Termine“ (eigener gelber Kasten), Legende (eigener grauer Kasten).
- Übergabe nur auf Knopfdruck, nie von selbst. Nummernmarker immer rot mit weißer Zahl, von Hand gesetzt.
- Einheiten werden nur in der Kräfteübersicht erfasst. Die Stärke oben zählt nur Kräfte an der Einsatzstelle.
- „Wichtig / Termine“ werden direkt hier eingetragen. Wetter automatisch aus dem Internet, von Hand änderbar und dann gekennzeichnet.
- PDF: Blatt 1 in DIN A3 quer, danach jedes Schadenkonto als volles Blatt in DIN A4.
- Karte: OpenStreetMap als Vorgabe, basemap.de als zweite.

## Karten und Dienste

- Kartenteile von OpenStreetMap weder speichern noch vorab laden (Nutzungsrichtlinie der Kachelserver). `public/sw.js` speichert nur basemap.de.
- Die Quellenangabe der Karte muss in App und PDF sichtbar bleiben. Nominatim nur auf „Suchen“, nicht beim Tippen abfragen.

## Daten

- Eine Lage ist `Lage` in `src/typen.ts`; alles Eingelesene läuft durch `normalisieren`. Datei und PDF: `{ format: 'tz-lagekarte', version: 1, exportiert, lagen: [Lage] }`,
  in der PDF als eingebettete Datei `tz-lagekarte.json`. Eingelesene Lagen bekommen eine neue Kennung und überschreiben nie eine vorhandene.
- `geaendert` ist der angezeigte „Stand (DTG)“: nur inhaltliche Änderungen setzen ihn, nicht Ansicht oder Wetter (`sichern(false)` in `src/main.ts`).
- `src/zeichen.json` wird mit `werkzeug/zeichen.py` erzeugt und nicht von Hand geändert. Kennungen stehen in gespeicherten Daten: nicht umbenennen.
- Kategorie „Schadenskonten“ (Issue #2): Kennung mit Farbe, z. B. `Schadenskonten/rot/Schadensstelle_2`. Reine Kartenzeichen, unabhängig vom Nummernmarker.
- `src/quellen/*.ts` sind Kopien der `typen.ts` der sendenden Apps, `src/blatt.ts` die des Blatts aus tz-app-schadenkonten. Änderungen dort hier nachziehen.

## Schnittstelle: Empfang aus Schadenkonten, Memo, Kräfteübersicht, Führungsharke

Änderungen immer in allen beteiligten Repos (dort jeweils `src/lagekarte.ts`).

- Daten: PDF mit eingebetteter Datei `tz-schadenkonten.json`, `tz-memo.json`, `tz-kraefteuebersicht.json` bzw. `tz-fuehrungsharke.json`.
- Schadenkonten kommen bei der direkten Übergabe als Sicherungsdaten (JSON) statt als PDF; `ausBytes` liest beides. Im Posteingang zeigt „Blätter ansehen“ sie deshalb in der App an (Issue #6).
- Neuer Tab: `https://lagekarte.tz-lehrte.de/#<app>-empfang` (`schadenkonten`, `memo`, `kraefteuebersicht`, `fuehrungsharke`). Die Lagekarte meldet `{ art: 'tz-lagekarte-bereit' }` an
  `window.opener`, erhält `{ art: 'tz-<app>', name, pdf }` und antwortet `{ art: 'tz-lagekarte-ergebnis', ok, text }`.
- Bereits geöffneter Tab: unsichtbares iframe `bruecke.html`. Nachrichten `tz-lagekarte-suchen`, `tz-<app>` → `tz-lagekarte-bruecke-bereit`, `tz-lagekarte-tabs`,
  `tz-lagekarte-ergebnis`, `tz-lagekarte-keiner`. Erlaubte Absender: `herkunftErlaubt` in `src/kanal.ts`.
- Anderes Gerät: `src/kopplung.ts`, `src/offline.ts`. `offline.ts` überträgt die Stelle der App in `APP_NAME`: Reihenfolge memo, kraefteuebersicht, fuehrungsharke, schadenkonten. Weitere nur hinten anfügen.

## Schnittstelle: Übergabe an das Einsatztagebuch (`tz-app-einsatztagebuch`)

`src/etb/`, dort `src/lagekarte.ts`. Adresse `#lagekarte-empfang`, Nachricht `{ art: 'tz-lagekarte', name, pdf }`, sonst wie in tz-app-meldung.
In der Liste der Apps für die Kopplung ohne Internet steht `lagekarte` an fünfter Stelle (meldung, atemschutz, einsatzauftrag, abstuetzung, lagekarte).
