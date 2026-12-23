import type { AppLang } from './lang-store';

/**
 * Hindi (Devanagari) display labels for Indian cities, highway hubs, and states.
 * Falls back gracefully to the original string when no translation is registered.
 */
const HINDI_PLACE_MAP: Record<string, string> = {
  // Metro & major cities
  mumbai: 'मुंबई',
  delhi: 'दिल्ली',
  'new delhi': 'नई दिल्ली',
  bengaluru: 'बेंगलुरु',
  bangalore: 'बेंगलुरु',
  hyderabad: 'हैदराबाद',
  chennai: 'चेन्नई',
  kolkata: 'कोलकाता',
  pune: 'पुणे',
  nagpur: 'नागपुर',
  ahmedabad: 'अहमदाबाद',
  jaipur: 'जयपुर',
  surat: 'सूरत',
  lucknow: 'लखनऊ',
  kanpur: 'कानपुर',
  indore: 'इंदौर',
  bhopal: 'भोपाल',
  patna: 'पटना',
  vadodara: 'वडोदरा',
  ghaziabad: 'गाज़ियाबाद',
  ludhiana: 'लुधियाना',
  agra: 'आगरा',
  nashik: 'नासिक',
  faridabad: 'फरीदाबाद',
  meerut: 'मेरठ',
  rajkot: 'राजकोट',
  varanasi: 'वाराणसी',
  srinagar: 'श्रीनगर',
  aurangabad: 'छत्रपति संभाजीनगर',
  'chhatrapati sambhajinagar': 'छत्रपति संभाजीनगर',
  dhanbad: 'धनबाद',
  amritsar: 'अमृतसर',
  'navi mumbai': 'नवी मुंबई',
  prayagraj: 'प्रयागराज',
  allahabad: 'प्रयागराज',
  ranchi: 'रांची',
  howrah: 'हावड़ा',
  coimbatore: 'कोयंबटूर',
  jabalpur: 'जबलपुर',
  gwalior: 'ग्वालियर',
  vijayawada: 'विजयवाड़ा',
  jodhpur: 'जोधपुर',
  madurai: 'मदुरै',
  raipur: 'रायपुर',
  kota: 'कोटा',
  chandigarh: 'चंडीगढ़',
  guwahati: 'गुवाहाटी',
  solapur: 'सोलापुर',
  hubballi: 'हुबली',
  hubli: 'हुबली',
  mysuru: 'मैसूरु',
  mysore: 'मैसूरु',
  thiruvananthapuram: 'तिरुवनंतपुरम',
  trivandrum: 'तिरुवनंतपुरम',
  kochi: 'कोच्चि',
  cochin: 'कोच्चि',
  visakhapatnam: 'विशाखापत्तनम',
  vizag: 'विशाखापत्तनम',
  bhubaneswar: 'भुवनेश्वर',
  dehradun: 'देहरादून',
  shimla: 'शिमला',
  udaipur: 'उदयपुर',
  mangaluru: 'मंगलुरु',
  mangalore: 'मंगलुरु',
  noida: 'नोएडा',
  'greater noida': 'ग्रेटर नोएडा',
  gurugram: 'गुरुग्राम',
  gurgaon: 'गुरुग्राम',
  thane: 'ठाणे',
  kolhapur: 'कोल्हापुर',
  amravati: 'अमरावती',
  wardha: 'वर्धा',
  akola: 'अकोला',
  jalgaon: 'जलगांव',
  jalna: 'जालना',
  igatpuri: 'इगतपुरी',
  lonavala: 'लोनावला',
  khandala: 'खंडाला',
  shirdi: 'शिरडी',
  mahabaleshwar: 'महाबलेश्वर',
  alibaug: 'अलीबाग',
  satara: 'सतारा',
  sangli: 'सांगली',
  dhule: 'धुले',
  nanded: 'नांदेड़',
  latur: 'लातूर',
  yavatmal: 'यवतमाल',
  chandrapur: 'चंद्रपुर',
  gondia: 'गोंदिया',
  bhandara: 'भंडारा',
  panaji: 'पणजी',
  'goa (panaji)': 'गोवा (पणजी)',
  goa: 'गोवा',
  ooty: 'ऊटी',
  kodaikanal: 'कोडाइकनाल',
  tirupati: 'तिरुपति',
  vellore: 'वेल्लोर',
  salem: 'सेलम',
  trichy: 'तिरुचिरापल्ली',
  tiruchirappalli: 'तिरुचिरापल्ली',
  kanyakumari: 'कन्याकुमारी',
  kozhikode: 'कोझिकोड',
  thrissur: 'त्रिशूर',
  ujjain: 'उज्जैन',
  ajmer: 'अजमेर',
  bikaner: 'बीकानेर',
  haridwar: 'हरिद्वार',
  rishikesh: 'ऋषिकेश',
  nainital: 'नैनीताल',
  manali: 'मनाली',
  dharamshala: 'धर्मशाला',
  jammu: 'जम्मू',
  leh: 'लेह',
  jamshedpur: 'जमशेदपुर',
  siliguri: 'सिलीगुड़ी',
  darjeeling: 'दार्जिलिंग',
  cuttack: 'कटक',
  puri: 'पुरी',
  shillong: 'शिलांग',
  imphal: 'इंफाल',
  agartala: 'अगरतला',
  aizawl: 'आइजोल',
  gangtok: 'गंगटोक',
  // States & UTs
  maharashtra: 'महाराष्ट्र',
  gujarat: 'गुजरात',
  karnataka: 'कर्नाटक',
  'tamil nadu': 'तमिलनाडु',
  telangana: 'तेलंगाना',
  'andhra pradesh': 'आंध्र प्रदेश',
  kerala: 'केरल',
  rajasthan: 'राजस्थान',
  'uttar pradesh': 'उत्तर प्रदेश',
  'madhya pradesh': 'मध्य प्रदेश',
  bihar: 'बिहार',
  'west bengal': 'पश्चिम बंगाल',
  odisha: 'ओडिशा',
  punjab: 'पंजाब',
  haryana: 'हरियाणा',
  uttarakhand: 'उत्तराखंड',
  'himachal pradesh': 'हिमाचल प्रदेश',
  assam: 'असम',
  jharkhand: 'झारखंड',
  chhattisgarh: 'छत्तीसगढ़',
  india: 'भारत',
  // Short state codes used in recent labels
  mh: 'महाराष्ट्र',
  rj: 'राजस्थान',
  tn: 'तमिलनाडु',
  ka: 'कर्नाटक',
  gj: 'गुजरात',
  up: 'उत्तर प्रदेश',
  mp: 'मध्य प्रदेश',
  dl: 'दिल्ली',
  hr: 'हरियाणा',
  pb: 'पंजाब',
  kl: 'केरल',
  ts: 'तेलंगाना',
  ap: 'आंध्र प्रदेश',
  wb: 'पश्चिम बंगाल',
};

function translateToken(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const direct = HINDI_PLACE_MAP[trimmed.toLowerCase()];
  if (direct) return direct;
  return trimmed;
}

/**
 * Convert an English place/city/label (e.g. "Mumbai, MH, India" or "Nagpur") into Hindi.
 * Preserves unknown words so arbitrary addresses remain accurate.
 */
export function toHindiPlace(input: string | null | undefined): string {
  if (!input) return '';
  const clean = input.trim();
  if (!clean) return '';

  // Already contains Devanagari characters
  if (/[\u0900-\u097F]/.test(clean)) return clean;

  // Whole-string match
  const whole = HINDI_PLACE_MAP[clean.toLowerCase()];
  if (whole) return whole;

  // Comma-separated label like "Jaipur, RJ, India"
  if (clean.includes(',')) {
    return clean
      .split(',')
      .map((part) => translateToken(part))
      .filter(Boolean)
      .join(', ');
  }

  return clean;
}

/**
 * Short Hindi city/place name (first segment before comma).
 */
export function toHindiShortPlace(input: string | null | undefined): string {
  if (!input) return '';
  const first = input.split(',')[0]?.trim() ?? input;
  return toHindiPlace(first);
}

const ENGLISH_REVERSE_MAP: Record<string, string> = Object.entries(HINDI_PLACE_MAP).reduce(
  (acc, [en, hi]) => {
    if (!acc[hi]) {
      // Title-case the English key cleanly
      acc[hi] = en.replace(/\b\w/g, (c) => c.toUpperCase());
    }
    return acc;
  },
  {} as Record<string, string>,
);

/**
 * Return English place label when `lang === 'en'`, Hindi when `lang === 'hi'`.
 * Never removes or loses the underlying place name.
 */
export function formatPlace(input: string | null | undefined, lang: AppLang): string {
  if (!input) return '';
  const clean = input.trim();
  if (!clean) return '';
  if (lang === 'hi') return toHindiPlace(clean);

  // Convert back from Devanagari if a saved label was stored in Hindi
  if (/[\u0900-\u097F]/.test(clean)) {
    const whole = ENGLISH_REVERSE_MAP[clean];
    if (whole) return whole;
    if (clean.includes(',')) {
      return clean
        .split(',')
        .map((p) => {
          const t = p.trim();
          return ENGLISH_REVERSE_MAP[t] ?? t;
        })
        .filter(Boolean)
        .join(', ');
    }
  }
  return clean;
}

export function formatShortPlace(input: string | null | undefined, lang: AppLang): string {
  if (!input) return '';
  const first = input.split(',')[0]?.trim() ?? input;
  return formatPlace(first, lang);
}
