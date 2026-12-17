# TZ-App Lagekarte

Web-App zum Führen einer **Lagekarte**: Detailkarte mit Folie, Führungsharke, Kräfteübersicht, Schadenkonten, Memos, Termine und Legende auf einer Seite.
Alles läuft im Browser, kein Login, kein eigener Server.

**Aufruf:** https://lagekarte.tz-lehrte.de/ (GitHub Pages)

## Funktionen

Die ausführliche Bedienungsanleitung steht in der App unter **„Anleitung“** (`anleitung.html`).
**Sie wird bei jeder Änderung der App mit angepasst** (siehe `CLAUDE.md`).

- **Karte**: OpenStreetMap oder basemap.de, UTM-Passkreuze, Nordpfeil, Maßstab, Suche nach Adresse oder Koordinate.
- **Folie**: 992 taktische Zeichen, Linien (auch als Pfeil), Flächen, Einsatzraum, Kreise, Texte; Messen; Rückgängig.
- **Übernahme** aus Schadenkonten, Memo, Kräfteübersicht und Führungsharke: per Knopf auf demselben Gerät, von einem anderen Gerät (kurzer Code oder ohne Internet), als PDF, Datei, Link oder QR-Code.
- **Nummernmarker** für Schadenkonten, von Hand gesetzt; bei erneuter Übergabe bleibt der Marker.
- **Wetter** am Einsatzort mit Windrichtung und Windstärke vom Deutschen Wetterdienst über Bright Sky, auch von Hand.
- **PDF**: Lagekarte in DIN A3 quer, jedes Schadenkonto dahinter als Blatt in DIN A4 hoch. Die Daten sind als `tz-lagekarte.json` eingebettet und lassen sich wieder einlesen.
- **Übergabe an das Einsatztagebuch** als Anlage, auf demselben oder einem anderen Gerät.

## Aufbau

TypeScript (strict) mit [Vite](https://vite.dev/), Karte mit [Leaflet](https://leafletjs.com/), Tests mit Vitest. GitHub Actions baut bei jedem Push auf `main`
und veröffentlicht `dist/` auf GitHub Pages (`.github/workflows/pages.yml`). In den Repository-Einstellungen muss unter *Settings → Pages → Source*
„GitHub Actions“ gewählt und als *Custom domain* `lagekarte.tz-lehrte.de` eingetragen sein (DNS: CNAME `lagekarte` → `lukas2138.github.io`).

| Pfad | Inhalt |
|---|---|
| `index.html`, `src/style.css` | Oberfläche |
| `anleitung.html` | Anleitung – bei jeder Änderung mitpflegen |
| `src/main.ts` | Bedienung |
| `src/typen.ts`, `src/speicher.ts` | Datenmodell der Lage, Ablage im Browser |
| `src/karte.ts`, `src/geo.ts`, `src/utm.ts` | Karte und Folie, Kartenrechnung, UTM |
| `src/tafel.ts`, `src/inhalt.ts`, `src/harkenbild.ts` | Bereiche rund um die Karte |
| `src/einlesen.ts`, `src/uebernahme.ts`, `src/quellen/` | Daten der anderen Apps lesen und übernehmen |
| `src/pdf.ts`, `src/kacheln.ts`, `src/blatt.ts`, `src/blattbild.ts` | PDF, Kartenbild, Schadenkonto-Blatt |
| `src/wetter.ts` | Wetter von Bright Sky |
| `src/kanal.ts`, `src/bruecke.ts`, `bruecke.html` | Übergabe an einen schon geöffneten Tab |
| `src/kopplung.ts`, `src/empfang.ts`, `src/offline.ts`, `src/posteingang.ts` | andere Geräte verbinden, Posteingang |
| `src/etb/` | Übergabe an das Einsatztagebuch |
| `src/zeichen.ts`, `src/zeichen.json`, `werkzeug/zeichen.py` | taktische Zeichen |
| `public/sw.js` | Offline-Fähigkeit |

```bash
npm install
npm run dev      # Entwicklung
npm run build    # Typprüfung, Tests, Build
```

Zum Testen gegen ein lokales Einsatztagebuch: `VITE_ETB_ADRESSE=http://localhost:5173/ npm run dev`.

## Quellen und Lizenzen

- Taktische Zeichen: [jonas-koeritz/Taktische-Zeichen](https://github.com/jonas-koeritz/Taktische-Zeichen), Zeichen CC0, Vorlagen CC BY 4.0 (`public/LICENSE-Taktische-Zeichen.txt`)
- Karten: © OpenStreetMap-Mitwirkende (ODbL); basemap.de / BKG (CC BY 4.0)
- Wetter: Deutscher Wetterdienst über [Bright Sky](https://brightsky.dev/)
- Adresssuche: [Nominatim](https://nominatim.org/) (OpenStreetMap)
