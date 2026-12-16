#!/usr/bin/env python3
"""Erzeugt src/zeichen.json aus den Vorlagen von github.com/jonas-koeritz/Taktische-Zeichen.

Aufruf: python3 werkzeug/zeichen.py <Pfad zum geklonten Repository>     (braucht: fonttools, brotli)

Alle Formen und Beschriftungen werden in Pfade aus M, L, C, Z mit absoluten Koordinaten (256 x 256) umgerechnet. Damit
zeichnen App (SVG) und PDF (pdf-lib) dieselben Daten, ohne Schriftdatei und als Vektoren.
Aufbau je Zeichen: { id, k: Kategorie, n: Name, b: [x0, y0, x1, y1] sichtbarer Bereich, f: [[d, Füllung, Linie, Stärke, Ausschnitt]] }
"""
import base64, io, json, math, re, sys
from pathlib import Path
from xml.etree import ElementTree as ET

from fontTools.misc.transform import Identity, Transform
from fontTools.pens.basePen import BasePen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path
from fontTools.ttLib import TTFont

QUELLE = Path(sys.argv[1])
ZIEL = Path(__file__).resolve().parent.parent / 'src' / 'zeichen.json'
FARBEN = json.loads((QUELLE / 'themes/default.json').read_text())

# Kategorien in der Reihenfolge der Auswahl. Der rote Nummernmarker eines übernommenen
# Schadenkontos gehört nicht dazu, ihn zeichnet die App selbst.
KATEGORIEN = [
    'THW_Einheiten', 'THW_Fahrzeuge', 'THW_Personen', 'THW_Gebäude', 'Führungsstellen', 'Einrichtungen',
    'Schadenskonten', 'Schäden', 'Gefahren', 'Maßnahmen', 'Personen', 'Gebäude', 'Sonstiges', 'Einheiten', 'Fahrzeuge',
    'Feuerwehr_Einheiten', 'Feuerwehr_Fahrzeuge', 'Feuerwehr_Personen', 'Feuerwehr_Gebäude',
    'Rettungswesen_Einheiten', 'Rettungswesen_Fahrzeuge', 'Rettungswesen_Personen', 'Rettungswesen_Einrichtungen',
    'Katastrophenschutz_Einheiten', 'Katastrophenschutz_Fahrzeuge', 'Katastrophenschutz_Gebäude',
    'Wasserrettung_Einheiten', 'Wasserrettung_Fahrzeuge', 'Wasserrettung_Personen', 'Wasserrettung_Einrichtungen', 'Wasserrettung_Gebäude',
    'Polizei_Einheiten', 'Polizei_Fahrzeuge', 'Bundeswehr_Einheiten', 'Bundeswehr_Fahrzeuge', 'Bundeswehr_Personen',
    'Zoll_Einheiten', 'Zoll_Fahrzeuge', 'Kommunal_Fahrzeuge', 'Fernmeldewesen',
]
# Einheiten, die es in dieser Form nicht mehr gibt, und ihre Führungskräfte
ENTFALLEN = {'THW_Einheiten/' + n for n in ('1._Bergungsgruppe', '1._Bergungsgruppe_ASH', '1._Bergungsgruppe_EGS',
                                            '2._Bergungsgruppe', '2._Bergungsgruppe_A', '2._Bergungsgruppe_B',
                                            'FGr_Beleuchtung', 'FGr_Beleuchtung_A', 'FGr_Beleuchtung_B')}
ENTFALLEN |= {'THW_Personen/' + n for n in ('Gruppenführer_B_1', 'Gruppenführer_B_2', 'Truppführer_B_1', 'Truppführer_B_2', 'Gruppenführer_Bel')}

schrift_text = (QUELLE / 'fonts/roboto_slab_bold.j2').read_text()
schrift = TTFont(io.BytesIO(base64.b64decode(re.search(r'base64,\s*([A-Za-z0-9+/=]+)', schrift_text).group(1))))
glyphen, cmap, em = schrift.getGlyphSet(), schrift.getBestCmap(), schrift['head'].unitsPerEm


def zahl(v):
    t = f'{v:.1f}'.rstrip('0').rstrip('.')
    return '0' if t == '-0' else t


class PfadStift(BasePen):
    """Schreibt M/L/C/Z; quadratische Kurven wandelt BasePen in kubische um."""

    def __init__(self):
        super().__init__(glyphen)
        self.t = []

    def _p(self, *ps):
        return ' '.join(f'{zahl(x)} {zahl(y)}' for x, y in ps)

    def _moveTo(self, p): self.t.append('M' + self._p(p))
    def _lineTo(self, p): self.t.append('L' + self._p(p))
    def _curveToOne(self, a, b, c): self.t.append('C' + self._p(a, b, c))
    def _closePath(self): self.t.append('Z')
    def _endPath(self): pass


def transform(s):
    t = Identity
    for art, werte in re.findall(r'(\w+)\(([^)]*)\)', s or ''):
        w = [float(x) for x in re.split(r'[\s,]+', werte.strip())]
        if art == 'translate': t = t.translate(w[0], w[1] if len(w) > 1 else 0)
        elif art == 'scale': t = t.scale(w[0], w[-1])
        elif art == 'rotate':
            x, y = (w[1], w[2]) if len(w) == 3 else (0, 0)
            t = t.translate(x, y).rotate(math.radians(w[0])).translate(-x, -y)
        elif art == 'skewX': t = t.skew(math.radians(w[0]), 0)
        elif art == 'skewY': t = t.skew(0, math.radians(w[0]))
        elif art == 'matrix': t = t.transform(Transform(*w))
        else: raise ValueError(art)
    return t


def stil(el):
    s = dict(el.attrib)
    for teil in el.get('style', '').split(';'):
        if ':' in teil:
            k, v = teil.split(':', 1)
            s[k.strip()] = v.strip().strip("'")
    return s


def masz(v, ganz=256.0):
    return float(v[:-1]) * ganz / 100 if v.endswith('%') else float(v.replace('px', ''))


def zeichnen(el, s, stift):
    """Form des Elements in den Stift zeichnen"""
    art = el.tag.split('}')[-1]
    n = lambda k, d='0': masz(s.get(k, d))
    if art == 'path':
        parse_path(s['d'], stift)
    elif art == 'rect':
        x, y, b, h = n('x'), n('y'), n('width'), n('height')
        stift.moveTo((x, y)); stift.lineTo((x + b, y)); stift.lineTo((x + b, y + h)); stift.lineTo((x, y + h)); stift.closePath()
    elif art == 'line':
        stift.moveTo((n('x1'), n('y1'))); stift.lineTo((n('x2'), n('y2'))); stift.endPath()
    elif art in ('ellipse', 'circle'):
        x, y, a, b, k = n('cx'), n('cy'), n('rx' if art == 'ellipse' else 'r'), n('ry' if art == 'ellipse' else 'r'), 0.5522847498
        stift.moveTo((x + a, y))
        for (c1, c2, p) in [((1, k), (k, 1), (0, 1)), ((-k, 1), (-1, k), (-1, 0)), ((-1, -k), (-k, -1), (0, -1)), ((k, -1), (1, -k), (1, 0))]:
            stift.curveTo(*[(x + a * u, y + b * v) for u, v in (c1, c2, p)])
        stift.closePath()
    elif art == 'text':
        text = ''.join(el.itertext()).strip()
        m = n('font-size') / em
        namen = [cmap[ord(z)] for z in text]
        breite = sum(glyphen[g].width for g in namen) * m
        x = n('x') - {'middle': breite / 2, 'end': breite}.get(s.get('text-anchor', 'start'), 0)
        for g in namen:
            glyphen[g].draw(TransformPen(stift, (m, 0, 0, -m, x, n('y'))))
            x += glyphen[g].width * m
    else:
        raise ValueError(f'Unbekanntes Element {art}')


def aufnahme(el, s, t):
    r = DecomposingRecordingPen(glyphen)
    zeichnen(el, s, TransformPen(r, t))
    return r


def als_pfad(*aufnahmen):
    p = PfadStift()
    for a in aufnahmen: a.replay(p)
    return ''.join(p.t)


def grenzen(a):
    b = BoundsPen(glyphen)
    a.replay(b)
    return b.bounds


def farbe(v):
    if v in (None, '', 'none'): return ''
    v = {'black': '#000000', 'white': '#FFFFFF'}.get(v, v).upper()
    if len(v) == 4: v = '#' + ''.join(z * 2 for z in v[1:])
    assert re.fullmatch(r'#[0-9A-F]{6}', v), v
    return v


def umwandeln(datei):
    text = datei.read_text()
    text = re.sub(r'\{%.*?%\}', '', text)
    text = re.sub(r'\{\{\s*(\w+)\.(\w+)\s*\}\}', lambda m: FARBEN[m[1]][m[2]], text)
    text = re.sub(r'<!DOCTYPE[^>]*>', '', text)
    text = re.sub(r',00(?=")', ',0', text)  # Schreibweise einer Vorlage, die fontTools nicht liest
    wurzel = ET.fromstring(text.strip())
    vb = wurzel.get('viewBox') or wurzel.get('viewbox')
    assert vb.split() == ['0', '0', '256', '256'], (datei, vb)
    ausschnitte = {}
    formen, kasten = [], []

    def durchlaufen(el, t):
        for k in el:
            art = k.tag.split('}')[-1]
            if art in ('title', 'style'): continue
            if art == 'defs':
                durchlaufen(k, t)
                continue
            if art == 'clipPath':
                ausschnitte[k.get('id')] = [aufnahme(e, stil(e), transform(e.get('transform'))) for e in k]
                continue
            if art == 'mask':
                # weiße Fläche mit schwarzen Aussparungen – als Ausschnitt nach der Gerade-Ungerade-Regel
                ausschnitte[k.get('id')] = [aufnahme(e, stil(e), Identity) for e in k]
                continue
            s = stil(k)
            tk = t.transform(transform(s.get('transform')))
            if art == 'g':
                assert not s.get('fill') and not s.get('stroke'), datei
                durchlaufen(k, tk)
                continue
            fuellung = farbe(s.get('fill') or '#000000')  # leere Angabe = ungültig, es gilt der Standard Schwarz
            linie = farbe(s.get('stroke'))
            staerke = masz(s.get('stroke-width', '1')) * math.sqrt(abs(tk[0] * tk[3] - tk[1] * tk[2])) if linie else 0
            if not staerke: linie = ''
            if art == 'line': fuellung = ''
            if not fuellung and not linie: continue
            a = aufnahme(k, s, tk)
            if not a.value:
                continue  # leere Beschriftung
            ref = re.match(r'url\(#(.+)\)', s.get('clip-path') or s.get('mask') or '')
            aus = ausschnitte[ref[1]] if ref else None
            formen.append([als_pfad(a), fuellung, linie, round(staerke, 2), als_pfad(*aus) if aus else ''])
            g = grenzen(a)
            r = staerke / 2
            g = (g[0] - r, g[1] - r, g[2] + r, g[3] + r)
            if aus and s.get('clip-path'):
                c = grenzen(aus[0])
                g = (max(g[0], c[0]), max(g[1], c[1]), min(g[2], c[2]), min(g[3], c[3]))
            kasten.append(g)

    durchlaufen(wurzel, Identity)
    b = [max(0, math.floor(min(g[0] for g in kasten))), max(0, math.floor(min(g[1] for g in kasten))),
         min(256, math.ceil(max(g[2] for g in kasten))), min(256, math.ceil(max(g[3] for g in kasten)))]
    return formen, b


def dateien(k):
    ordner = QUELLE / 'symbols' / k
    if k != 'Schadenskonten': return sorted(ordner.glob('*.j2'))
    # Unterordner je Farbe; Schadenskonto und Schadensstelle, erst ohne Nummer, dann 1 bis 20 in Zahlenfolge
    nummer = lambda d: int((re.search(r'_(\d+)$', d.stem) or [0, 0])[1])
    return [d for f in ('rot', 'gelb', 'weiß') for d in sorted((ordner / f).glob('*.j2'), key=lambda d: (d.stem.split('_')[0], nummer(d)))]


aus = []
for k in KATEGORIEN:
    for datei in dateien(k):
        kennung = str(datei.relative_to(QUELLE / 'symbols').with_suffix(''))
        if kennung in ENTFALLEN: continue
        # „Bedingung …“ sind dehnbare Vorlagen für Fernmeldeskizzen (512 x 256), keine Kartenzeichen
        if datei.stem.startswith('Bedingung'): continue
        f, b = umwandeln(datei)
        # Schreibfehler der Vorlage nur im angezeigten Namen berichtigen, die Kennung bleibt wie in tz-app-schadenkonten.
        # Führungsstellen heißen in der Vorlage nur „EL“, „UEAL“ … – angezeigt wird ihr ausgeschriebener Titel.
        titel = re.search(r'<title>(.*?)</title>', datei.read_text())
        name = titel[1].strip() if k == 'Führungsstellen' and titel else datei.stem.replace('_', ' ').replace('Wassser', 'Wasser')
        if k == 'Schadenskonten':
            art, _, nr = datei.stem.partition('_')
            name = f'{art} {datei.parent.name} {nr}'.strip()
        aus.append({'id': kennung, 'k': k, 'n': name, 'b': b, 'f': f})
ZIEL.write_text(json.dumps(aus, ensure_ascii=False, separators=(',', ':')) + '\n')
print(f'{len(aus)} Zeichen, {ZIEL.stat().st_size // 1024} KB')
