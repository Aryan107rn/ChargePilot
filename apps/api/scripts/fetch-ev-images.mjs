import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CATALOG_PATH = path.resolve(__dirname, '../src/db/data/india-ev-catalog-2026.json');

// Explicit Wikipedia titles for tricky / India-specific model names
const WIKI_TITLE_OVERRIDES = {
  'ev-in-001': ['Vayve Eva'],
  'ev-in-002': ['Strom R3'],
  'ev-in-004': ['Tata Tiago EV', 'Tata Tiago'],
  'ev-in-005': ['MG Comet EV', 'Wuling Air EV'],
  'ev-in-006': ['Tata Punch EV', 'Tata Punch'],
  'ev-in-007': ['Citroën C3 (CC21)', 'Citroën ë-C3'],
  'ev-in-008': ['Tata Tigor EV', 'Tata Tigor'],
  'ev-in-009': ['Tata Nexon EV', 'Tata Nexon'],
  'ev-in-010': ['Tata Tigor', 'Tata Xpres-T'],
  'ev-in-011': ['Kia Syros'],
  'ev-in-012': ['Mahindra XUV 3XO'],
  'ev-in-013': ['MG Windsor EV', 'Baojun Cloud'],
  'ev-in-014': ['Mahindra XUV400', 'Mahindra XUV300'],
  'ev-in-015': ['Suzuki e Vitara', 'Suzuki eVX'],
  'ev-in-016': ['Tata Curvv'],
  'ev-in-017': ['MG ZS EV', 'MG ZS (crossover)'],
  'ev-in-018': ['Hyundai Creta Electric', 'Hyundai Creta'],
  'ev-in-019': ['Kia Carens Clavis EV', 'Kia Carens'],
  'ev-in-020': ['VinFast VF 6'],
  'ev-in-021': ['Tata Sierra'],
  'ev-in-022': ['Mahindra BE 6', 'Mahindra BE 6e'],
  'ev-in-023': ['MG Hector', 'Baojun 530'],
  'ev-in-024': ['VinFast VF 7', 'VinFast MPV'],
  'ev-in-025': ['Mahindra XEV 9e', 'Mahindra XUV.e9'],
  'ev-in-026': ['Tata Harrier EV', 'Tata Harrier'],
  'ev-in-027': ['Mahindra XEV 9e'],
  'ev-in-028': ['VinFast Limo Green', 'VinFast VF 5'],
  'ev-in-029': ['VinFast VF 7'],
  'ev-in-030': ['Suzuki e Vitara'],
  'ev-in-031': ['BYD Atto 3'],
  'ev-in-032': ['BYD M6 (2024)', 'BYD e6'],
  'ev-in-033': ['BYD Seal'],
  'ev-in-034': ['BYD Sealion 7'],
  'ev-in-035': ['Hyundai Ioniq 5'],
  'ev-in-036': ['Volvo XC40 Recharge', 'Volvo EX40'],
  'ev-in-037': ['Tesla Model Y'],
  'ev-in-038': ['BMW iX1'],
  'ev-in-039': ['Mini Countryman'],
  'ev-in-040': ['Volvo C40', 'Volvo EC40'],
  'ev-in-041': ['Mercedes-Benz CLA'],
  'ev-in-042': ['Kia EV6'],
  'ev-in-043': ['Mercedes-Benz EQA'],
  'ev-in-044': ['BMW i4'],
  'ev-in-045': ['Mercedes-Benz GLC'],
  'ev-in-046': ['Maxus Mifa 9', 'MG M9'],
  'ev-in-047': ['BMW i5'],
  'ev-in-048': ['MG Cyberster'],
  'ev-in-049': ['Denza D9'],
  'ev-in-050': ['Lexus ES'],
  'ev-in-051': ['Volvo EX90'],
  'ev-in-052': ['Mercedes-Benz EQS'],
  'ev-in-053': ['BMW iX'],
  'ev-in-054': ['Denza Z9 GT', 'Denza Z9'],
  'ev-in-055': ['Porsche Taycan'],
  'ev-in-056': ['Audi e-tron GT'],
  'ev-in-057': ['Porsche Cayenne'],
  'ev-in-058': ['BMW i7'],
  'ev-in-059': ['Lotus Eletre'],
  'ev-in-060': ['Rolls-Royce Spectre'],
};

const BAD_EXT = /\.(svg|gif|tif|tiff)$/i;
const BAD_NAME = /(logo|wordmark|icon|flag|map|badge|emblem|diagram|chart)/i;
const UA = 'ChargePilot-EV-Catalog/1.0 (https://chargepilot.local)';

function isGoodPhoto(url) {
  if (!url || typeof url !== 'string') return false;
  if (BAD_EXT.test(url.split('?')[0] ?? '')) return false;
  if (BAD_NAME.test(url)) return false;
  return true;
}

async function fetchPageThumb(title) {
  const url =
    'https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=pageimages&piprop=thumbnail&pithumbsize=800&titles=' +
    encodeURIComponent(title);
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) return null;
  const data = await res.json();
  const pages = Object.values(data?.query?.pages ?? {});
  for (const page of pages) {
    const src = page?.thumbnail?.source;
    if (src && isGoodPhoto(src)) {
      return { url: src, title: page.title };
    }
  }
  return null;
}

async function searchCommonsPhoto(query) {
  const url =
    'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=5&gsrsearch=' +
    encodeURIComponent(query) +
    '&prop=imageinfo&iiprop=url|mime&iiurlwidth=800';
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) return null;
  const data = await res.json();
  const pages = Object.values(data?.query?.pages ?? {});
  for (const page of pages) {
    const info = page?.imageinfo?.[0];
    if (!info) continue;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(info.mime)) continue;
    const candidate = info.thumburl || info.url;
    if (candidate && isGoodPhoto(candidate)) {
      return { url: candidate, title: page.title };
    }
  }
  return null;
}

async function main() {
  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  let kept = 0;
  let fetched = 0;
  const missing = [];

  for (const v of catalog.vehicles) {
    if (v.image_url) {
      if (!v.image_source) v.image_source = 'Autocar India';
      kept += 1;
      console.log(`KEEP  ${v.id} ${v.model}`);
      continue;
    }

    let found = null;
    const titles = WIKI_TITLE_OVERRIDES[v.id] ?? [v.model, `${v.make} ${v.model}`];
    for (const t of titles) {
      try {
        found = await fetchPageThumb(t);
        if (found) break;
      } catch {
        // continue
      }
    }

    if (!found) {
      try {
        found = await searchCommonsPhoto(`${v.model} car`);
      } catch {
        // ignore
      }
    }

    if (found) {
      v.image_url = found.url;
      v.image_source = 'Wikimedia Commons';
      fetched += 1;
      console.log(`FOUND ${v.id} ${v.model} -> ${found.title}`);
    } else {
      missing.push(`${v.id} ${v.model}`);
      console.log(`MISS  ${v.id} ${v.model}`);
    }
  }

  fs.writeFileSync(CATALOG_PATH, JSON.stringify(catalog, null, 2) + '\n', 'utf8');
  console.log(`\nDone! Kept=${kept}, Fetched=${fetched}, Missing=${missing.length}`);
  if (missing.length > 0) console.log('Missing:', missing.join(', '));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
