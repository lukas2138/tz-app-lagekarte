// UTM-Koordinaten (WGS 84) – für Passkreuze, Anzeige und Suche. Reihenentwicklung nach Krüger, Abweichung im Millimeterbereich.

export interface Utm {
  zone: number;
  /** Zonenband, z. B. „U“ */
  band: string;
  ost: number;
  nord: number;
}

const A = 6378137;
const F = 1 / 298.257223563;
const N = F / (2 - F);
const AA = (A / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64);
const K0 = 0.9996;
const ALPHA = [N / 2 - (2 / 3) * N ** 2 + (5 / 16) * N ** 3, (13 / 48) * N ** 2 - (3 / 5) * N ** 3, (61 / 240) * N ** 3];
const BETA = [N / 2 - (2 / 3) * N ** 2 + (37 / 96) * N ** 3, N ** 2 / 48 + N ** 3 / 15, (17 / 480) * N ** 3];
const DELTA = [2 * N - (2 / 3) * N ** 2 - 2 * N ** 3, (7 / 3) * N ** 2 - (8 / 5) * N ** 3, (56 / 15) * N ** 3];
const E2 = (2 * Math.sqrt(N)) / (1 + N);
const GRAD = Math.PI / 180;

const BAENDER = 'CDEFGHJKLMNPQRSTUVWXX';

export const zoneFuer = (lng: number): number => Math.min(60, Math.max(1, Math.floor((lng + 180) / 6) + 1));

export function nachUtm(lat: number, lng: number, zone = zoneFuer(lng)): Utm {
  const phi = lat * GRAD;
  const lam = (lng - (zone * 6 - 183)) * GRAD;
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - E2 * Math.atanh(E2 * Math.sin(phi)));
  const xi = Math.atan2(t, Math.cos(lam));
  const eta = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
  let e = eta;
  let n = xi;
  ALPHA.forEach((a, i) => {
    const j = 2 * (i + 1);
    e += a * Math.cos(j * xi) * Math.sinh(j * eta);
    n += a * Math.sin(j * xi) * Math.cosh(j * eta);
  });
  const band = BAENDER[Math.min(20, Math.max(0, Math.floor((lat + 80) / 8)))] ?? '';
  return { zone, band, ost: 500000 + K0 * AA * e, nord: (lat < 0 ? 1e7 : 0) + K0 * AA * n };
}

export function vonUtm(u: Pick<Utm, 'zone' | 'ost' | 'nord'>, sued = false): [lat: number, lng: number] {
  const xi = (u.nord - (sued ? 1e7 : 0)) / (K0 * AA);
  const eta = (u.ost - 500000) / (K0 * AA);
  let x = xi;
  let y = eta;
  BETA.forEach((b, i) => {
    const j = 2 * (i + 1);
    x -= b * Math.sin(j * xi) * Math.cosh(j * eta);
    y -= b * Math.cos(j * xi) * Math.sinh(j * eta);
  });
  const chi = Math.asin(Math.sin(x) / Math.cosh(y));
  let phi = chi;
  DELTA.forEach((d, i) => (phi += d * Math.sin(2 * (i + 1) * chi)));
  return [phi / GRAD, u.zone * 6 - 183 + Math.atan2(Math.sinh(y), Math.cos(x)) / GRAD];
}

/** z. B. „32U 568200 5803900“ */
export const utmText = (u: Utm): string => `${u.zone}${u.band} ${String(Math.round(u.ost)).padStart(6, '0')} ${String(Math.round(u.nord)).padStart(7, '0')}`;

const OST100 = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'];
const NORD100 = ['ABCDEFGHJKLMNPQRSTUV', 'FGHJKLMNPQRSTUVABCDE'];

/** Liest „52.37, 9.97“, UTM „32U 568200 5803900“ oder MGRS/UTMREF „32U NC 68200 03900“; null, wenn der Text keine Koordinate ist. */
export function koordinateLesen(text: string): [number, number] | null {
  const t = text.trim();
  const g = /^(-?\d{1,2}(?:[.,]\d+)?)\s*°?\s*[N]?\s*[;,\s]\s*(-?\d{1,3}(?:[.,]\d+)?)\s*°?\s*[EO]?$/i.exec(t);
  if (g?.[1] && g[2] && /[.,]\d/.test(g[1])) {
    const [a, b] = [g[1], g[2]].map((x) => Number(x.replace(',', '.'))) as [number, number];
    if (Math.abs(a) <= 84 && Math.abs(b) <= 180) return [a, b];
  }
  const u = /^(\d{1,2})\s*([C-HJ-NP-X])\s+(\d{6})(?:[.,]\d+)?\s+(\d{7})(?:[.,]\d+)?$/i.exec(t);
  if (u?.[1] && u[2] && u[3] && u[4]) {
    const zone = Number(u[1]);
    if (zone >= 1 && zone <= 60) return vonUtm({ zone, ost: Number(u[3]), nord: Number(u[4]) }, u[2].toUpperCase() < 'N');
  }
  const m = /^(\d{1,2})\s*([C-HJ-NP-X])\s*([A-HJ-NP-Z])([A-HJ-NP-V])\s*([\d\s]+)$/i.exec(t);
  if (m?.[1] && m[2] && m[3] && m[4] && m[5]) {
    const zone = Number(m[1]);
    const ziffern = m[5].replace(/\s/g, '');
    if (zone < 1 || zone > 60 || ziffern.length % 2 || ziffern.length > 10 || ziffern.length < 4) return null;
    const halb = ziffern.length / 2;
    const spalte = OST100[(zone - 1) % 3]?.indexOf(m[3].toUpperCase()) ?? -1;
    const reihe = NORD100[(zone - 1) % 2]?.indexOf(m[4].toUpperCase()) ?? -1;
    if (spalte < 0 || reihe < 0) return null;
    const f = 10 ** (5 - halb);
    const ost = (spalte + 1) * 1e5 + Number(ziffern.slice(0, halb)) * f;
    let nord = reihe * 1e5 + Number(ziffern.slice(halb)) * f;
    // 2000-km-Streifen über das Zonenband bestimmen
    const band = m[2].toUpperCase();
    const breite = BAENDER.indexOf(band) * 8 - 80;
    const unten = nachUtm(Math.max(-80, breite), zone * 6 - 183, zone).nord - 1e5;
    while (nord < unten) nord += 2e6;
    return vonUtm({ zone, ost, nord }, band < 'N');
  }
  return null;
}
