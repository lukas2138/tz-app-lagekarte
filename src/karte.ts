// Detailkarte mit Folie: Hintergrundkarte (Leaflet), Zeichen, Linien, Flächen, Texte, Nummernmarker der Schadenkonten, Passkreuze.
// Die Karte ändert die Objekte der Lage direkt und meldet jede abgeschlossene Änderung über `geaendert`.

import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { QUELLEN, flaeche, flaecheText, laenge, laengeText, massstab, mitte, passkreuze } from './geo';
import { BLAU, neueId, type Hintergrund, type KontoAufKarte, type Lage, type Objekt, type ObjektArt, type Punkt } from './typen';
import { zeichen, zeichenSvg } from './zeichen';

export type Werkzeug = 'auswahl' | 'messen' | ObjektArt;

/** Text über der Karte, solange ein Werkzeug aktiv ist */
const HINWEIS: Readonly<Record<Werkzeug, string>> = {
  auswahl: '',
  zeichen: 'Auf die Karte tippen, um das Zeichen zu setzen.',
  linie: 'Punkte der Linie antippen, dann „Fertig“.',
  flaeche: 'Ecken der Fläche antippen, dann „Fertig“.',
  raum: 'Ecken des Einsatzraums antippen, dann „Fertig“.',
  kreis: 'Mittelpunkt antippen, dann einen Punkt auf dem Kreis.',
  text: 'Auf die Karte tippen, um den Text zu setzen.',
  messen: 'Punkte antippen. Angezeigt werden Strecke und, ab drei Punkten, die Fläche.',
};

const esc = (s: string): string => s.replace(/[&<>"']/g, (z) => `&#${z.charCodeAt(0)};`);
const ll = (p: Punkt): L.LatLngTuple => [p[0], p[1]];
const punkt = (p: L.LatLng): Punkt => {
  const w = p.wrap();
  return [Math.round(w.lat * 1e7) / 1e7, Math.round(w.lng * 1e7) / 1e7];
};

export interface KartenRueckmeldung {
  /** Objekte oder Marker wurden geändert; `vorher` macht einen Schritt rückgängig-fähig */
  vorher(): void;
  geaendert(): void;
  gewaehlt(id: string | null): void;
  werkzeug(w: Werkzeug, hinweis: string, zeichnet: boolean): void;
  konto(id: string): string;
  kontoKnopf(id: string, aktion: string): void;
  ansicht(): void;
}

export class Karte {
  readonly map: L.Map;
  private lage: Lage;
  private hintergrund: L.TileLayer | null = null;
  private readonly folie = L.layerGroup();
  private readonly griffe = L.layerGroup();
  private readonly skizze = L.layerGroup();
  private readonly kreuze: HTMLElement;
  private readonly leiste: HTMLElement;
  private werkzeug: Werkzeug = 'auswahl';
  private punkte: Punkt[] = [];
  private maus: Punkt | null = null;
  private zeichenId = '';
  private kontoId = '';
  gewaehlt: string | null = null;
  folieAn = true;

  constructor(el: HTMLElement, lage: Lage, private readonly r: KartenRueckmeldung) {
    this.lage = lage;
    this.map = L.map(el, { zoomControl: false, attributionControl: false, doubleClickZoom: false, maxZoom: 19, minZoom: 3 });
    L.control.attribution({ position: 'bottomright', prefix: false }).addTo(this.map);
    L.control.zoom({ position: 'bottomright', zoomInTitle: 'Vergrößern', zoomOutTitle: 'Verkleinern' }).addTo(this.map);
    this.folie.addTo(this.map);
    this.griffe.addTo(this.map);
    this.skizze.addTo(this.map);
    this.kreuze = L.DomUtil.create('div', 'passkreuze', el);
    this.leiste = L.DomUtil.create('div', 'massstab', el);
    this.map.setView(ll(lage.ansicht.m), lage.ansicht.zoom);
    this.map.on('move zoom resize', () => this.randRendern());
    this.map.on('moveend', () => {
      this.lage.ansicht = { m: punkt(this.map.getCenter()), zoom: this.map.getZoom() };
      this.r.ansicht();
    });
    this.map.on('click', (e) => this.klick(punkt(e.latlng)));
    this.map.on('dblclick', () => this.werkzeug !== 'messen' && this.fertig());
    this.map.on('mousemove', (e) => {
      if (!this.punkte.length) return;
      this.maus = punkt(e.latlng);
      this.skizzeRendern();
    });
    new ResizeObserver(() => this.map.invalidateSize({ animate: false })).observe(el);
    this.setzeLage(lage);
  }

  get groesse(): { b: number; h: number } {
    const s = this.map.getSize();
    return { b: s.x, h: s.y };
  }

  setzeLage(lage: Lage): void {
    const andere = lage.id !== this.lage.id;
    this.lage = lage;
    if (andere) this.map.setView(ll(lage.ansicht.m), lage.ansicht.zoom, { animate: false });
    if (andere) this.werkzeugSetzen('auswahl');
    this.hintergrundSetzen(lage.hintergrund);
    this.waehlen(null);
    this.randRendern();
  }

  hintergrundSetzen(h: Hintergrund): void {
    const q = QUELLEN[h];
    this.hintergrund?.remove();
    this.hintergrund = L.tileLayer(q.url, { maxZoom: 19, maxNativeZoom: q.maxZoom, attribution: q.html, crossOrigin: 'anonymous', className: 'kacheln' }).addTo(this.map);
    this.hintergrund.bringToBack();
  }

  zeigen(p: Punkt, zoom = Math.max(this.map.getZoom(), 16)): void {
    this.map.setView(ll(p), zoom);
  }

  folieSchalten(an: boolean): void {
    this.folieAn = an;
    if (an) this.folie.addTo(this.map);
    else {
      this.werkzeugSetzen('auswahl');
      this.waehlen(null);
      this.folie.remove();
    }
  }

  // ---------- Werkzeuge ----------

  werkzeugSetzen(w: Werkzeug, zeichenId = ''): void {
    this.werkzeug = w;
    this.zeichenId = zeichenId;
    this.kontoId = '';
    this.punkte = [];
    this.maus = null;
    this.skizze.clearLayers();
    if (w !== 'auswahl') {
      if (!this.folieAn) this.folieSchalten(true);
      this.waehlen(null);
    }
    this.map.getContainer().classList.toggle('setzt', w !== 'auswahl');
    this.r.werkzeug(w, HINWEIS[w], false);
  }

  /** Nummernmarker eines Schadenkontos mit dem nächsten Antippen setzen */
  kontoSetzen(id: string): void {
    this.werkzeugSetzen('auswahl');
    if (!this.folieAn) this.folieSchalten(true);
    this.kontoId = id;
    this.map.closePopup();
    this.map.getContainer().classList.add('setzt');
    this.r.werkzeug('auswahl', `Auf die Karte tippen, um Schadenkonto ${this.lage.konten.find((k) => k.konto.id === id)?.konto.nr.trim() || 'ohne Nummer'} zu setzen.`, true);
  }

  get beschaeftigt(): boolean {
    return this.werkzeug !== 'auswahl' || !!this.kontoId;
  }

  private neu(o: Pick<Objekt, 'art' | 'p'> & Partial<Objekt>): void {
    this.r.vorher();
    const n: Objekt = { id: neueId(), t: '', farbe: o.art === 'text' ? '#000000' : o.art === 'raum' ? BLAU : '#D00000', g: o.art === 'text' ? 18 : 72, ...o };
    this.lage.objekte.push(n);
    this.werkzeugSetzen('auswahl');
    this.waehlen(n.id);
    this.r.geaendert();
  }

  private klick(p: Punkt): void {
    if (this.kontoId) {
      const k = this.lage.konten.find((e) => e.konto.id === this.kontoId);
      this.r.vorher();
      if (k) k.pos = p;
      this.werkzeugSetzen('auswahl');
      this.rendern();
      this.r.geaendert();
      return;
    }
    switch (this.werkzeug) {
      case 'auswahl':
        this.waehlen(null);
        return;
      case 'zeichen':
        this.neu({ art: 'zeichen', p: [p], z: this.zeichenId, dreh: 0 });
        return;
      case 'text':
        this.neu({ art: 'text', p: [p], t: 'Text' });
        return;
      case 'kreis': {
        const m = this.punkte[0];
        if (!m) break;
        const radius = Math.round(laenge([m, p]));
        if (radius >= 1) this.neu({ art: 'kreis', p: [m], r: radius });
        return;
      }
      default:
    }
    // ein Doppeltipp liefert zwei Punkte an derselben Stelle
    const letzter = this.punkte.at(-1);
    if (letzter && this.map.latLngToContainerPoint(ll(letzter)).distanceTo(this.map.latLngToContainerPoint(ll(p))) < 6) return;
    this.punkte.push(p);
    this.skizzeRendern();
    this.r.werkzeug(this.werkzeug, this.messText() || HINWEIS[this.werkzeug], true);
  }

  private messText(): string {
    if (this.werkzeug !== 'messen' || this.punkte.length < 2) return '';
    return `Strecke ${laengeText(laenge(this.punkte))}${this.punkte.length > 2 ? ` · Fläche ${flaecheText(flaeche(this.punkte))}` : ''}`;
  }

  /** Linie oder Fläche abschließen. Liefert einen Hinweis, wenn noch Punkte fehlen. */
  fertig(): string {
    const w = this.werkzeug;
    if (w === 'messen') {
      this.werkzeugSetzen('auswahl');
      return '';
    }
    if (w !== 'linie' && w !== 'flaeche' && w !== 'raum') return '';
    const noetig = w === 'linie' ? 2 : 3;
    if (this.punkte.length < noetig) return `Es fehlen noch Punkte: mindestens ${noetig} antippen.`;
    this.neu({ art: w, p: this.punkte, ...(w === 'raum' ? { t: 'Einsatzraum', strich: true } : {}) });
    return '';
  }

  letztenPunktWeg(): boolean {
    if (!this.punkte.length) return false;
    this.punkte.pop();
    this.skizzeRendern();
    return true;
  }

  private skizzeRendern(): void {
    this.skizze.clearLayers();
    const stil: L.PolylineOptions = { color: '#003399', weight: 3, dashArray: '6 6', interactive: false };
    const alle = [...this.punkte, ...(this.maus ? [this.maus] : [])];
    const m = this.punkte[0];
    if (this.werkzeug === 'kreis' && m) {
      const r = this.maus ? laenge([m, this.maus]) : 0;
      if (r) L.circle(ll(m), { ...stil, radius: r, fillOpacity: 0.08 }).addTo(this.skizze);
      if (r) L.tooltip({ permanent: true, direction: 'top', offset: [0, -6] }).setLatLng(ll(this.maus ?? m)).setContent(`Radius ${laengeText(r)}`).addTo(this.skizze);
    } else if (this.werkzeug === 'flaeche' || this.werkzeug === 'raum' || (this.werkzeug === 'messen' && alle.length > 2)) L.polygon(alle.map(ll), { ...stil, fillOpacity: 0.08 }).addTo(this.skizze);
    else L.polyline(alle.map(ll), stil).addTo(this.skizze);
    for (const p of this.punkte) L.circleMarker(ll(p), { radius: 5, color: '#003399', fillColor: '#fff', fillOpacity: 1, weight: 2, interactive: false }).addTo(this.skizze);
  }

  // ---------- Folie ----------

  waehlen(id: string | null): void {
    this.gewaehlt = id;
    this.rendern();
    this.r.gewaehlt(id);
  }

  rendern(): void {
    this.folie.clearLayers();
    this.griffe.clearLayers();
    const reihe: readonly ObjektArt[] = ['raum', 'flaeche', 'kreis', 'linie', 'zeichen', 'text'];
    for (const art of reihe) for (const o of this.lage.objekte) if (o.art === art) this.objekt(o);
    for (const k of this.lage.konten) if (k.pos) this.konto(k);
  }

  private anklickbar(l: L.Layer, o: Objekt): void {
    l.on('click', (e) => {
      if (this.beschaeftigt) return; // der Klick gehört dem Werkzeug
      L.DomEvent.stop(e as unknown as Event);
      if (this.gewaehlt !== o.id) this.waehlen(o.id);
    });
  }

  private objekt(o: Objekt): void {
    const gewaehlt = o.id === this.gewaehlt;
    const [p0] = o.p;
    if (!p0) return;
    if (o.art === 'zeichen' || o.art === 'text') return this.marke(o, p0, gewaehlt);
    const stil: L.PathOptions = {
      color: o.farbe, weight: gewaehlt ? 6 : 4, fillColor: o.farbe, fillOpacity: o.art === 'raum' ? 0.05 : 0.15, bubblingMouseEvents: true,
      ...(o.strich ? { dashArray: '14 8' } : {}),
    };
    const form = o.art === 'linie' ? L.polyline(o.p.map(ll), { ...stil, fill: false }) : o.art === 'kreis' ? L.circle(ll(p0), { ...stil, radius: o.r ?? 1 }) : L.polygon(o.p.map(ll), stil);
    this.anklickbar(form, o);
    form.addTo(this.folie);
    if (o.art === 'linie' && o.pfeil) this.pfeilspitze(o);
    if (o.t.trim()) {
      // Beschriftung: Einsatzraum oben am Rand, sonst in der Mitte
      const ort: Punkt = o.art === 'raum' ? ([...o.p].sort((a, b) => b[0] - a[0])[0] ?? p0) : o.art === 'kreis' ? p0 : o.art === 'linie' ? (o.p[Math.floor((o.p.length - 1) / 2)] ?? p0) : mitte(o.p);
      const s = o.art === 'raum' ? `background:${o.farbe};color:#fff;border-color:${o.farbe}` : `color:${o.farbe};border-color:${o.farbe}`;
      L.marker(ll(ort), { interactive: false, keyboard: false, icon: L.divIcon({ className: 'kartenzeichen', iconSize: [0, 0], html: `<span class="schild" style="${s}">${esc(o.t)}</span>` }) }).addTo(this.folie);
    }
    if (gewaehlt) this.griffeZeigen(o);
  }

  private pfeilspitze(o: Objekt): void {
    const [a, b] = [o.p.at(-2), o.p.at(-1)];
    if (!a || !b) return;
    const z = this.map.getZoom();
    const [pa, pb] = [this.map.project(ll(a), z), this.map.project(ll(b), z)];
    const w = (Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180) / Math.PI;
    L.marker(ll(b), { interactive: false, keyboard: false, icon: L.divIcon({ className: 'kartenzeichen', iconSize: [0, 0], html: `<svg class="pfeil" viewBox="-20 -10 22 20" style="transform:rotate(${w}deg)"><path d="M1 0L-18 -9L-18 9Z" fill="${o.farbe}"/></svg>` }) }).addTo(this.folie);
  }

  private marke(o: Objekt, p: Punkt, gewaehlt: boolean): void {
    let html: string;
    const groesse: [number, number] = [0, 0];
    if (o.art === 'text') html = `<span class="freitext" style="color:${o.farbe};font-size:${o.g}px">${esc(o.t || ' ')}</span>`;
    else {
      const z = zeichen(o.z ?? '');
      const m = o.g / 256;
      const t = o.t.trim() ? `<span class="zeichen-text">${esc(o.t)}</span>` : '';
      if (z) {
        const [x0, y0, x1, y1] = z.b;
        // Drehpunkt und Ort ist immer die Mitte der Zeichenfläche (128 | 128)
        html = `<span class="zeichen-bild" style="width:${(x1 - x0) * m}px;height:${(y1 - y0) * m}px;left:${(x0 - 128) * m}px;top:${(y0 - 128) * m}px;transform-origin:${(128 - x0) * m}px ${(128 - y0) * m}px;transform:rotate(${o.dreh ?? 0}deg)">${zeichenSvg(z)}</span><span class="zeichen-unter" style="top:${(Math.max(y1, 160) - 128) * m + 2}px">${t}</span>`;
      } else html = `<span class="zeichen-fehlt" title="${esc(o.z ?? '')}">?</span><span class="zeichen-unter" style="top:16px">${t}</span>`;
    }
    const mk = L.marker(ll(p), { draggable: true, keyboard: true, title: o.art === 'text' ? '' : (zeichen(o.z ?? '')?.n ?? ''), icon: L.divIcon({ className: `kartenzeichen${gewaehlt ? ' gewaehlt' : ''}`, iconSize: groesse, html }) });
    mk.on('dragstart', () => this.r.vorher());
    mk.on('dragend', () => {
      o.p = [punkt(mk.getLatLng())];
      this.waehlen(o.id);
      this.r.geaendert();
    });
    mk.on('keydown', (e) => (e as L.LeafletKeyboardEvent).originalEvent.key === 'Enter' && this.waehlen(o.id));
    this.anklickbar(mk, o);
    mk.addTo(this.folie);
  }

  private griff(p: Punkt, klein: boolean, beim: (p: Punkt) => void, fertig: () => void, start: () => void = () => undefined): L.Marker {
    const g = L.marker(ll(p), { draggable: true, zIndexOffset: 2000, icon: L.divIcon({ className: `griff${klein ? ' klein' : ''}`, iconSize: klein ? [14, 14] : [18, 18] }) });
    g.on('dragstart', () => {
      this.r.vorher();
      start();
    });
    g.on('drag', () => beim(punkt(g.getLatLng())));
    g.on('dragend', () => {
      fertig();
      this.rendern();
      this.r.geaendert();
    });
    return g.addTo(this.griffe);
  }

  /** Griffe an den Ecken (ziehen), dazwischen kleine Griffe für neue Ecken; Doppeltipp entfernt eine Ecke */
  private griffeZeigen(o: Objekt): void {
    const nichts = (): void => undefined;
    if (o.art === 'kreis') {
      const m = o.p[0] as Punkt;
      const rand = L.latLng(ll(m)).toBounds((o.r ?? 1) * 2);
      this.griff(m, false, (p) => (o.p = [p]), nichts);
      this.griff([m[0], rand.getEast()], false, (p) => (o.r = Math.max(1, Math.round(laenge([o.p[0] as Punkt, p])))), nichts);
      return;
    }
    const offen = o.art === 'linie';
    const mindestens = offen ? 2 : 3;
    o.p.forEach((p, i) => {
      const g = this.griff(p, false, (n) => (o.p[i] = n), nichts);
      g.on('dblclick', (e) => {
        L.DomEvent.stop(e as unknown as Event);
        if (o.p.length <= mindestens) return;
        this.r.vorher();
        o.p.splice(i, 1);
        this.rendern();
        this.r.geaendert();
      });
      const n = o.p[i + 1] ?? (offen ? null : o.p[0]);
      if (n) this.griff(mitte([p, n]), true, (x) => (o.p[i + 1] = x), nichts, () => o.p.splice(i + 1, 0, mitte([p, n])));
    });
  }

  private konto(k: KontoAufKarte): void {
    const nr = k.konto.nr.trim();
    const id = k.konto.id;
    const mk = L.marker(ll(k.pos as Punkt), {
      draggable: true,
      zIndexOffset: 1000,
      title: `Schadenkonto ${nr}`,
      icon: L.divIcon({ className: 'nummer', iconSize: [40, 40], html: `<span style="font-size:${nr.length > 3 ? 12 : nr.length > 2 ? 15 : 20}px">${esc(nr)}</span>` }),
    });
    mk.on('dragstart', () => this.r.vorher());
    mk.on('dragend', () => {
      k.pos = punkt(mk.getLatLng());
      this.r.geaendert();
    });
    mk.bindPopup(() => {
      const d = document.createElement('div');
      d.className = 'konto-popup';
      d.innerHTML = this.r.konto(id);
      d.addEventListener('click', (ev) => {
        const a = (ev.target as HTMLElement).closest<HTMLElement>('[data-konto-aktion]')?.dataset.kontoAktion;
        if (a) this.r.kontoKnopf(id, a);
      });
      return d;
    }, { maxWidth: 300, minWidth: 220 });
    mk.on('click', () => this.beschaeftigt && mk.closePopup());
    mk.addTo(this.folie);
  }

  // ---------- Rand ----------

  private randRendern(): void {
    const c = this.map.getCenter();
    const z = this.map.getZoom();
    const { b, h } = this.groesse;
    this.kreuze.innerHTML = passkreuze([c.lat, c.lng], z, b, h)
      .map((k) => {
        const p = this.map.latLngToContainerPoint(ll(k.p));
        return `<span class="passkreuz ${k.links ? 'links' : 'rechts'}" style="left:${p.x}px;top:${p.y}px"><i></i><b>${k.text}</b></span>`;
      })
      .join('');
    const m = massstab(c.lat, z, 110);
    this.leiste.innerHTML = `<i style="width:${m.px}px"></i>${m.text}`;
  }
}
