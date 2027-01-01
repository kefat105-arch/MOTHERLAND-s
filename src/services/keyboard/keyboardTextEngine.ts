import type { KeyboardLanguage } from './keyboardLanguages';

// ============================================================================
// 1. BANGLA AVRO PHONETIC TRANSLITERATION ENGINE
// ============================================================================

const AVRO_WORD_OVERRIDES: Record<string, string> = {
  ami: 'আমি',
  amra: 'আমরা',
  amake: 'আমাকে',
  amar: 'আমার',
  amader: 'আমাদের',
  tumi: 'তুমি',
  tomra: 'তোমরা',
  tomake: 'তোমাকে',
  tomar: 'তোমার',
  tomader: 'তোমাদের',
  tui: 'তুই',
  tor: 'তোর',
  apni: 'আপনি',
  apnar: 'আপনার',
  apnake: 'আপনাকে',
  apnara: 'আপনারা',
  she: 'সে',
  se: 'সে',
  tar: 'তার',
  tara: 'তারা',
  tini: 'তিনি',
  bangla: 'বাংলা',
  bangladesh: 'বাংলাদেশ',
  bangladeshi: 'বাংলাদেশি',
  dhaka: 'ঢাকা',
  motherland: 'মাদারল্যান্ড',
  valo: 'ভালো',
  bhalo: 'ভালো',
  valobashi: 'ভালোবাসি',
  bhalobashi: 'ভালোবাসি',
  valobasha: 'ভালোবাসা',
  bhalobasha: 'ভালোবাসা',
  kemon: 'কেমন',
  kmn: 'কেমন',
  aso: 'আছো',
  acho: 'আছো',
  achen: 'আছেন',
  achi: 'আছি',
  asi: 'আছি',
  ache: 'আছে',
  ase: 'আছে',
  nai: 'নাই',
  nei: 'নেই',
  ki: 'কি',
  kothay: 'কোথায়',
  kothai: 'কোথায়',
  kobe: 'কবে',
  keno: 'কেন',
  kivabe: 'কিভাবে',
  kibhabe: 'কিভাবে',
  dhonnobad: 'ধন্যবাদ',
  shukriya: 'শুকরিয়া',
  salam: 'সালাম',
  assalamu: 'আসসালামু',
  alaikum: 'আলাইকুম',
  walaikum: 'ওয়ালাইকুম',
  allah: 'আল্লাহ',
  alhamdulillah: 'আলহামদুলিল্লাহ',
  inshallah: 'ইনশাআল্লাহ',
  mashallah: 'মাশাআল্লাহ',
  subhanallah: 'সুবহানাল্লাহ',
  bondhu: 'বন্ধু',
  bhai: 'ভাই',
  vai: 'ভাই',
  apu: 'আপু',
  bon: 'বোন',
  ma: 'মা',
  baba: 'বাবা',
  sundor: 'সুন্দর',
  shundor: 'সুন্দর',
  onek: 'অনেক',
  onk: 'অনেক',
  khub: 'খুব',
  kt: 'কত',
  koto: 'কত',
  kotha: 'কথা',
  koro: 'করো',
  korcho: 'করছো',
  korchi: 'করছি',
  korchen: 'করছেন',
  kore: 'করে',
  korbo: 'করব',
  hobe: 'হবে',
  hoyeche: 'হয়েছে',
  hoyese: 'হয়েছে',
  hoye: 'হয়ে',
  hoy: 'হয়',
  na: 'না',
  ha: 'হ্যাঁ',
  hya: 'হ্যাঁ',
  ji: 'জি',
  hmm: 'হুম',
  hm: 'হুম',
  thik: 'ঠিক',
  thak: 'থাক',
  ei: 'এই',
  oi: 'ওই',
  eta: 'এটা',
  ota: 'ওটা',
  ekhon: 'এখন',
  akhon: 'এখন',
  tokhon: 'তখন',
  aj: 'আজ',
  ajke: 'আজকে',
  kal: 'কাল',
  kalke: 'কালকে',
  shokal: 'সকাল',
  dupurer: 'দুপুরের',
  bikal: 'বিকাল',
  rat: 'রাত',
  shubho: 'শুভ',
  shuvo: 'শুভ',
  din: 'দিন',
  gan: 'গান',
  chobi: 'ছবি',
  movie: 'মুভি',
  natok: 'নাটক',
  golpo: 'গল্প',
  kobita: 'কবিতা',
  desh: 'দেশ',
  priyo: 'প্রিয়',
  manush: 'মানুষ',
  jibon: 'জীবন',
  shomoy: 'সময়',
  somoy: 'সময়',
  khabar: 'খাবার',
  pani: 'পানি',
  cha: 'চা',
  bhat: 'ভাত',
  kacchi: 'কাচ্চি',
  biryani: 'বিরিয়ানি',
  koi: 'কই',
  ken: 'কেন',
  jabo: 'যাবো',
  asho: 'আসো',
  asbo: 'আসবো',
  dekho: 'দেখো',
  dekhi: 'দেখি',
  dekhbo: 'দেখবো',
  shuno: 'শোনো',
  shuni: 'শুনছি',
  jani: 'জানি',
  janina: 'জানিনা',
  bol: 'বল',
  bolo: 'বলো',
  bolchi: 'বলছি',
  parbo: 'পারবো',
  pari: 'পारी'.replace('पारी', 'পারি'),
  dorkar: 'দরকার',
  lagbe: 'লাগবে',
  darun: 'দারুণ',
  oshadharon: 'অসাধারণ',
  mojar: 'মজার',
  moja: 'মজা',
  kosto: 'কষ্ট',
  khushi: 'খুশি',
  chomotkar: 'চমৎকার',
  aschorjo: 'আশ্চর্য',
  bujhlam: 'বুঝলাম',
  bujhechi: 'বুঝেছি',
  bujhini: 'বুঝিনি',
  parlam: 'পারলাম',
  dekhlam: 'দেখলাম',
  dekhechi: 'দেখেছি',
  shunlam: 'শুনলাম',
  shunechi: 'শুনেছি',
  bollam: 'বললাম',
  bolechi: 'বলেছি',
  korechi: 'করেছি',
  korte: 'করতে',
  korben: 'করবেন',
  korun: 'করুন',
  hobena: 'হবেনা',
  hoise: 'হইছে',
  hoiche: 'হয়েছে',
  ekta: 'একটা',
  ekdom: 'একদম',
  ektu: 'একটু',
  asole: 'আসলে',
  ashole: 'আসলে',
  sotti: 'সত্যি',
  shotti: 'সত্যি',
  shobai: 'সবাই',
  sobai: 'সবাই',
  shobar: 'সবার',
  sobar: 'সবার',
  shob: 'সব',
  sob: 'সব',
  shobkichu: 'সবকিছু',
  sobkichu: 'সবকিছু',
  mon: 'মন',
  mone: 'মনে',
  haste: 'হাসতে',
  hashi: 'হাসি',
  kanna: 'কান্না',
  swapno: 'স্বপ্ন',
  sopno: 'স্বপ্ন',
  asha: 'আশা',
  bishwas: 'বিশ্বাস',
  bissas: 'বিশ্বাস',
  protidin: 'প্রতিদিন',
  shondha: 'সন্ধ্যা',
  dupur: 'দুপুর',
  ranna: 'রান্না',
  khawa: 'খাওয়া',
  ghor: 'ঘর',
  bari: 'বাড়ি',
  gram: 'গ্রাম',
  shohor: 'শহর',
  chhatro: 'ছাত্র',
  kaj: 'কাজ',
  taka: 'টাকা',
  poisha: 'পয়সা',
  mobile: 'মোবাইল',
  phone: 'ফোন',
  video: 'ভিডিও',
  ganer: 'গানের',
  gaan: 'গান',
  cinema: 'সিনেমা',
  comment: 'কমেন্ট',
  like: 'লাইক',
  share: 'শেয়ার',
  follow: 'ফলো',
  subscribe: 'সাবস্ক্রাইব',
  super: 'সুপার',
  nice: 'নাইস',
  best: 'বেস্ট',
  love: 'লাভ',
  sorry: 'সরি',
  thanks: 'থ্যাংকস',
  welcome: 'ওয়েলকাম',
  hello: 'হ্যালো',
  bondhura: 'বন্ধুরা',
  bhaijan: 'ভাইজান',
  vaia: 'ভাইয়া',
  bhaiya: 'ভাইয়া',
  dada: 'দাদা',
  didi: 'দিদি',
  chacha: 'চাচা',
  mama: 'মামা',
  khala: 'খালা',
  ammu: 'আম্মু',
  abbu: 'আব্বু',
  bhalo_laglo: 'ভালো লাগলো',
  laglo: 'লাগলো',
  lage: 'লাগে',
  lagche: 'লাগছে',
  lagse: 'লাগছে',
  keno_jano: 'কেন যেন',
  jano: 'যেন',
  kintu: 'কিন্তু',
  tahole: 'তাহলে',
  tobe: 'তবে',
  ar: 'আর',
  ebong: 'এবং',
  ba: 'বা',
  athoba: 'অথবা',
  jodi: 'যদি',
  jodio: 'যদিও',
  karon: 'কারণ',
  tai: 'তাই',
  shejonno: 'সেজন্য',
  sejonno: 'সেজন্য',
  jonno: 'জন্য',
  sathe: 'সাথে',
  shathe: 'সাথে',
  upore: 'উপরে',
  niche: 'নিচে',
  samne: 'সামনে',
  shamne: 'সামনে',
  pichone: 'পিছনে',
  piche: 'পিছে',
  vitore: 'ভিতরে',
  baire: 'বাইরে',
  ekhane: 'এখানে',
  okhane: 'ওখানে',
  sekhane: 'সেখানে',
  shekhane: 'সেখানে',
  akhane: 'এখানে',
  amio: 'আমিও',
  tumio: 'তুমিও',
  apnio: 'আপনিও',
  keu: 'কেউ',
  kichu: 'কিছু',
  kichui: 'কিছুই',
  ekhono: 'এখনো',
  akhono: 'এখনো',
  kokhono: 'কখনো',
  shobshomoy: 'সবসময়',
  sobsomoy: 'সবসময়',
  protibar: 'প্রতিবার',
  abar: 'আবার',
  notun: 'নতুন',
  purono: 'পুরনো',
  boro: 'বড়',
  choto: 'ছোট',
  prochur: 'প্রচুর',
  alpo: 'অল্প',
  beshi: 'বেশি',
  kom: 'কম',
  shohoj: 'সহজ',
  kothin: 'কঠিন',
  shotti_kotha: 'সত্যি কথা',
  mithya: 'মিথ্যা',
  alokito: 'আলোকিত',
  andhokar: 'অন্ধকার',
  bristi: 'বৃষ্টি',
  rod: 'রোদ',
  akash: 'আকাশ',
  nodi: 'নদী',
  ful: 'ফুল',
  pahar: 'পাহাড়',
  somudro: 'সমুদ্র',
  shomudro: 'সমুদ্র',
  chand: 'চাঁদ',
  tara_sky: 'তারা',
  shurjo: 'সূর্য',
  pakhi: 'পাখি',
  gach: 'গাছ',
  boi: 'বই',
  kalam: 'কলম',
  school: 'স্কুল',
  college: 'কলেজ',
  university: 'বিশ্ববিদ্যালয়',
  porikkha: 'পরীক্ষা',
  khela: 'খেলা',
  cricket: 'ক্রিকেট',
  football: 'ফুটবল',
  jitbo: 'জিতবো',
  shabash: 'সাবাশ',
  shuvokamona: 'শুভকামনা',
  shubhokamona: 'শুভকামনা',
  eid: 'ঈদ',
  mubarak: 'মোবারক',
  puja: 'পূজা',
  jonmodin: 'জন্মদিন',
  biye: 'বিয়ে',
};

const BN_CONSONANTS: Array<[string, string]> = [
  ['kkh', 'ক্ষ'],
  ['kSh', 'ক্ষ'],
  ['ksh', 'ক্ষ'],
  ['Ng', 'ঙ'],
  ['ng', 'ং'],
  ['ch', 'চ'],
  ['Ch', 'ছ'],
  ['jh', 'ঝ'],
  ['kh', 'খ'],
  ['gh', 'ঘ'],
  ['Th', 'ঠ'],
  ['Dh', 'ঢ'],
  ['th', 'ত'],
  ['dh', 'দ'],
  ['ph', 'ফ'],
  ['bh', 'ভ'],
  ['sh', 'শ'],
  ['Sh', 'ষ'],
  ['rh', 'ঢ়'],
  ['Rh', 'ঢ়'],
  ['k', 'ক'],
  ['g', 'গ'],
  ['c', 'চ'],
  ['j', 'জ'],
  ['T', 'ট'],
  ['D', 'ড'],
  ['N', 'ণ'],
  ['t', 'ত'],
  ['d', 'দ'],
  ['n', 'ন'],
  ['p', 'প'],
  ['f', 'ফ'],
  ['b', 'ব'],
  ['v', 'ভ'],
  ['m', 'ম'],
  ['z', 'য'],
  ['r', 'র'],
  ['l', 'ল'],
  ['S', 'ষ'],
  ['s', 'স'],
  ['h', 'হ'],
  ['R', 'ড়'],
  ['y', 'য়'],
  ['Y', 'য়'],
  ['w', 'ও'],
  ['q', 'ক'],
  ['x', 'ক্স'],
];

const BN_VOWELS: Array<[string, string, string]> = [
  // [token, standalone, kar]
  ['rri', 'ঋ', 'ৃ'],
  ['oo', 'উ', 'ু'],
  ['ou', 'ঔ', 'ৌ'],
  ['oi', 'ঐ', 'ৈ'],
  ['OI', 'ঐ', 'ৈ'],
  ['OU', 'ঔ', 'ৌ'],
  ['aa', 'আ', 'া'],
  ['ee', 'ঈ', 'ী'],
  ['ii', 'ঈ', 'ী'],
  ['uu', 'ঊ', 'ূ'],
  ['A', 'আ', 'া'],
  ['a', 'আ', 'া'],
  ['I', 'ঈ', 'ী'],
  ['i', 'ই', 'ি'],
  ['U', 'ঊ', 'ূ'],
  ['u', 'উ', 'ু'],
  ['E', 'এ', 'ে'],
  ['e', 'এ', 'ে'],
  ['O', 'ও', 'ো'],
  ['o', 'অ', ''],
];

const BN_CONJ_PAIRS = new Set([
  'কক', 'কত', 'কন', 'কম', 'কর', 'কল', 'কষ', 'খর', 'গন', 'গধ', 'গম', 'গর', 'গল',
  'ঙক', 'ঙখ', 'ঙগ', 'ঙঘ', 'চচ', 'চছ', 'জজ', 'জঞ', 'জব', 'জর', 'ঞচ', 'ঞছ', 'ঞজ',
  'টট', 'টর', 'ডড', 'ডর', 'ণট', 'ণঠ', 'ণড', 'ণন', 'তত', 'তথ', 'তন', 'তম', 'তব', 'তর',
  'থর', 'দদ', 'দধ', 'দব', 'দভ', 'দম', 'দর', 'ধর', 'ধব', 'নত', 'নথ', 'নদ', 'নধ', 'নন', 'নম', 'নস',
  'পট', 'পত', 'পন', 'পপ', 'পর', 'পল', 'পস', 'ফর', 'ফল', 'বজ', 'বদ', 'বধ', 'বব', 'বর', 'বল',
  'ভব', 'ভর', 'ভল', 'মন', 'মপ', 'মফ', 'মব', 'মভ', 'মম', 'মর', 'মল', 'যর',
  'লক', 'লগ', 'লট', 'লপ', 'লম', 'লল', 'শচ', 'শছ', 'শন', 'শব', 'শম', 'শর', 'শল',
  'ষক', 'ষট', 'ষঠ', 'ষণ', 'ষপ', 'ষফ', 'ষম', 'সক', 'সখ', 'সট', 'সত', 'সথ', 'সন', 'সপ', 'সফ', 'সব', 'সম', 'সর', 'সল',
  'হন', 'হম', 'হর', 'হল',
]);

export function transliterateAvroBangla(rawInput: string): string {
  if (!rawInput) return '';
  const lower = rawInput.toLowerCase();
  if (rawInput === lower && AVRO_WORD_OVERRIDES[lower]) {
    return AVRO_WORD_OVERRIDES[lower];
  }

  let i = 0;
  let out = '';
  let prevWasConsonant = false;
  let prevConsonantChar = '';

  while (i < rawInput.length) {
    const rest = rawInput.slice(i);

    if (rest.startsWith('^^') || rest.startsWith('^')) {
      out += 'ঁ';
      prevWasConsonant = false;
      i += rest.startsWith('^^') ? 2 : 1;
      continue;
    }
    if (rest.startsWith(':')) {
      out += 'ঃ';
      prevWasConsonant = false;
      i += 1;
      continue;
    }
    if (rest.startsWith(',,')) {
      out += '্';
      prevWasConsonant = false;
      i += 2;
      continue;
    }
    if (rest[0] === '.') {
      out += '।';
      prevWasConsonant = false;
      i += 1;
      continue;
    }

    // Try vowel match
    let vowelMatched = false;
    for (const [pat, standalone, kar] of BN_VOWELS) {
      if (rest.startsWith(pat)) {
        if (prevWasConsonant) {
          out += kar;
        } else {
          out += standalone;
        }
        prevWasConsonant = false;
        prevConsonantChar = '';
        i += pat.length;
        vowelMatched = true;
        break;
      }
    }
    if (vowelMatched) continue;

    // Try consonant match
    let consMatched = false;
    for (const [pat, bnChar] of BN_CONSONANTS) {
      if (rest.startsWith(pat)) {
        if (bnChar === 'ং' || bnChar === 'য়') {
          out += bnChar;
          prevWasConsonant = false;
          prevConsonantChar = '';
        } else {
          if (
            prevWasConsonant &&
            prevConsonantChar &&
            BN_CONJ_PAIRS.has(prevConsonantChar + bnChar)
          ) {
            out += '্' + bnChar;
          } else {
            out += bnChar;
          }
          prevWasConsonant = true;
          prevConsonantChar = bnChar;
        }
        i += pat.length;
        consMatched = true;
        break;
      }
    }
    if (consMatched) continue;

    // Fallback digit/punctuation passthrough
    out += rawInput[i];
    prevWasConsonant = false;
    prevConsonantChar = '';
    i += 1;
  }

  return out;
}

export function getAvroSuggestions(phoneticBuffer: string): string[] {
  if (!phoneticBuffer) return [];
  const primary = transliterateAvroBangla(phoneticBuffer);
  const results = new Set<string>();
  if (primary) results.add(primary);

  const lower = phoneticBuffer.toLowerCase();
  for (const [latin, bn] of Object.entries(AVRO_WORD_OVERRIDES)) {
    if (latin === lower) {
      results.add(bn);
    }
  }
  for (const [latin, bn] of Object.entries(AVRO_WORD_OVERRIDES)) {
    if (latin.startsWith(lower)) {
      results.add(bn);
      if (results.size >= 8) break;
    }
  }
  if (primary && results.size < 8) {
    for (const w of BN_COMMON_WORDS) {
      if (w.startsWith(primary)) {
        results.add(w);
        if (results.size >= 8) break;
      }
    }
  }
  return Array.from(results).slice(0, 8);
}

// ============================================================================
// 2. HINDI PHONETIC ENGINE (HINGLISH -> DEVANAGARI)
// ============================================================================

const HI_WORD_OVERRIDES: Record<string, string> = {
  namaste: 'नमस्ते',
  namaskar: 'नमस्कार',
  bharat: 'भारत',
  india: 'इंडिया',
  dhanyawad: 'धन्यवाद',
  shukriya: 'शुक्रिया',
  kya: 'क्या',
  kaise: 'कैसे',
  kaisa: 'कैसा',
  aap: 'आप',
  tum: 'तुम',
  main: 'मैं',
  hum: 'हम',
  pyar: 'प्यार',
  dil: 'दिल',
  accha: 'अच्छा',
  badiya: 'बढ़िया',
  sundar: 'सुंदर',
  dost: 'दोस्त',
  bhai: 'भाई',
  ji: 'जी',
  haan: 'हाँ',
  nahi: 'नहीं',
  subah: 'सुबह',
  raat: 'रात',
};

const HI_CONSONANTS: Array<[string, string]> = [
  ['kh', 'ख'], ['gh', 'घ'], ['ch', 'च'], ['jh', 'झ'], ['Th', 'ठ'], ['Dh', 'ढ'],
  ['th', 'थ'], ['dh', 'ध'], ['ph', 'फ'], ['bh', 'भ'], ['sh', 'श'], ['Sh', 'ष'],
  ['k', 'क'], ['g', 'ग'], ['c', 'च'], ['j', 'ज'], ['T', 'ट'], ['D', 'ड'],
  ['N', 'ण'], ['t', 'त'], ['d', 'द'], ['n', 'न'], ['p', 'प'], ['f', 'फ'],
  ['b', 'ब'], ['v', 'व'], ['w', 'व'], ['m', 'म'], ['y', 'य'], ['r', 'र'],
  ['l', 'ल'], ['s', 'स'], ['h', 'ह'],
];

const HI_VOWELS: Array<[string, string, string]> = [
  ['aa', 'आ', 'ा'], ['ee', 'ई', 'ी'], ['oo', 'ऊ', 'ू'], ['ai', 'ऐ', 'ै'], ['au', 'औ', 'ौ'],
  ['a', 'अ', ''], ['A', 'आ', 'ा'], ['i', 'इ', 'ि'], ['I', 'ई', 'ी'],
  ['u', 'उ', 'ु'], ['U', 'ऊ', 'ू'], ['e', 'ए', 'े'], ['o', 'ओ', 'ो'],
];

export function transliterateHindiPhonetic(raw: string): string {
  if (!raw) return '';
  const low = raw.toLowerCase();
  if (HI_WORD_OVERRIDES[low]) return HI_WORD_OVERRIDES[low];
  let i = 0;
  let out = '';
  let prevCons = false;
  while (i < raw.length) {
    const rest = raw.slice(i);
    let matched = false;
    for (const [pat, standalone, matra] of HI_VOWELS) {
      if (rest.startsWith(pat)) {
        out += prevCons ? matra : standalone;
        prevCons = false;
        i += pat.length;
        matched = true;
        break;
      }
    }
    if (matched) continue;
    for (const [pat, char] of HI_CONSONANTS) {
      if (rest.startsWith(pat)) {
        out += char;
        prevCons = true;
        i += pat.length;
        matched = true;
        break;
      }
    }
    if (matched) continue;
    out += raw[i];
    prevCons = false;
    i += 1;
  }
  return out;
}

// ============================================================================
// 3. KOREAN 2-SET HANGUL SYLLABLE COMPOSER
// ============================================================================

const HANGUL_BASE = 0xac00;
const HANGUL_END = 0xd7a3;
const CHOSEONG = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ',
  'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
];
const JUNGSEONG = [
  'ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅘ',
  'ㅙ', 'ㅚ', 'ㅛ', 'ㅜ', 'ㅝ', 'ㅞ', 'ㅟ', 'ㅠ', 'ㅡ', 'ㅢ', 'ㅣ',
];
const JONGSEONG = [
  '', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ',
  'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ',
  'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
];

const COMPOUND_JUNG: Record<string, string> = {
  'ㅗㅏ': 'ㅘ', 'ㅗㅐ': 'ㅙ', 'ㅗㅣ': 'ㅚ',
  'ㅜㅓ': 'ㅝ', 'ㅜㅔ': 'ㅞ', 'ㅜㅣ': 'ㅟ',
  'ㅡㅣ': 'ㅢ',
};

const COMPOUND_JONG: Record<string, string> = {
  'ㄱㅅ': 'ㄳ', 'ㄴㅈ': 'ㄵ', 'ㄴㅎ': 'ㄶ',
  'ㄹㄱ': 'ㄺ', 'ㄹㅁ': 'ㄻ', 'ㄹㅂ': 'ㄼ', 'ㄹㅅ': 'ㄽ', 'ㄹㅌ': 'ㄾ', 'ㄹㅍ': 'ㄿ', 'ㄹㅎ': 'ㅀ',
  'ㅂㅅ': 'ㅄ',
};

const SPLIT_COMPOUND_JONG: Record<string, [string, string]> = {
  'ㄳ': ['ㄱ', 'ㅅ'], 'ㄵ': ['ㄴ', 'ㅈ'], 'ㄶ': ['ㄴ', 'ㅎ'],
  'ㄺ': ['ㄹ', 'ㄱ'], 'ㄻ': ['ㄹ', 'ㅁ'], 'ㄼ': ['ㄹ', 'ㅂ'], 'ㄽ': ['ㄹ', 'ㅅ'],
  'ㄾ': ['ㄹ', 'ㅌ'], 'ㄿ': ['ㄹ', 'ㅍ'], 'ㅀ': ['ㄹ', 'ㅎ'], 'ㅄ': ['ㅂ', 'ㅅ'],
};

function composeHangulChar(lIdx: number, vIdx: number, tIdx = 0): string {
  return String.fromCharCode(HANGUL_BASE + (lIdx * 21 + vIdx) * 28 + tIdx);
}

function decomposeHangulChar(ch: string): { l: number; v: number; t: number } | null {
  if (!ch) return null;
  const code = ch.charCodeAt(0);
  if (code < HANGUL_BASE || code > HANGUL_END) return null;
  const offset = code - HANGUL_BASE;
  const t = offset % 28;
  const v = ((offset - t) / 28) % 21;
  const l = Math.floor((offset - t) / 28 / 21);
  return { l, v, t };
}

export function applyHangulKey(prevTailChar: string, jamo: string): { replaceLen: number; text: string } {
  const isVowel = JUNGSEONG.includes(jamo);
  const isCons = CHOSEONG.includes(jamo);
  const dec = decomposeHangulChar(prevTailChar);

  if (!prevTailChar) return { replaceLen: 0, text: jamo };

  // Prev tail is standalone consonant + incoming vowel -> syllable!
  if (!dec && isVowel) {
    const lIdx = CHOSEONG.indexOf(prevTailChar);
    const vIdx = JUNGSEONG.indexOf(jamo);
    if (lIdx >= 0 && vIdx >= 0) {
      return { replaceLen: 1, text: composeHangulChar(lIdx, vIdx, 0) };
    }
    return { replaceLen: 0, text: jamo };
  }

  // Prev tail is a complete Hangul syllable
  if (dec) {
    if (isVowel) {
      // No jongseong yet -> try compound vowel
      if (dec.t === 0) {
        const combV = COMPOUND_JUNG[JUNGSEONG[dec.v] + jamo];
        if (combV) {
          return { replaceLen: 1, text: composeHangulChar(dec.l, JUNGSEONG.indexOf(combV), 0) };
        }
        return { replaceLen: 0, text: jamo };
      }
      // Has jongseong -> move last jongseong into next syllable's initial!
      const jongChar = JONGSEONG[dec.t];
      const splitJong = SPLIT_COMPOUND_JONG[jongChar];
      const vIdx = JUNGSEONG.indexOf(jamo);
      if (splitJong) {
        const remainIdx = JONGSEONG.indexOf(splitJong[0]);
        const nextL = CHOSEONG.indexOf(splitJong[1]);
        if (remainIdx >= 0 && nextL >= 0) {
          return {
            replaceLen: 1,
            text: composeHangulChar(dec.l, dec.v, remainIdx) + composeHangulChar(nextL, vIdx, 0),
          };
        }
      } else {
        const nextL = CHOSEONG.indexOf(jongChar);
        if (nextL >= 0) {
          return {
            replaceLen: 1,
            text: composeHangulChar(dec.l, dec.v, 0) + composeHangulChar(nextL, vIdx, 0),
          };
        }
      }
    } else if (isCons) {
      if (dec.t === 0) {
        const tIdx = JONGSEONG.indexOf(jamo);
        if (tIdx > 0) {
          return { replaceLen: 1, text: composeHangulChar(dec.l, dec.v, tIdx) };
        }
      } else {
        const combT = COMPOUND_JONG[JONGSEONG[dec.t] + jamo];
        if (combT) {
          return { replaceLen: 1, text: composeHangulChar(dec.l, dec.v, JONGSEONG.indexOf(combT)) };
        }
      }
    }
  }

  return { replaceLen: 0, text: jamo };
}

export function backspaceHangulChar(tailChar: string): string | null {
  const dec = decomposeHangulChar(tailChar);
  if (!dec) return null;
  if (dec.t > 0) {
    const split = SPLIT_COMPOUND_JONG[JONGSEONG[dec.t]];
    if (split) {
      return composeHangulChar(dec.l, dec.v, JONGSEONG.indexOf(split[0]));
    }
    return composeHangulChar(dec.l, dec.v, 0);
  }
  return CHOSEONG[dec.l];
}

// ============================================================================
// 4. JAPANESE ROMAJI -> HIRAGANA ENGINE
// ============================================================================

const ROMAJI_TABLE: Record<string, string> = {
  kya: 'きゃ', kyu: 'きゅ', kyo: 'きょ',
  sha: 'しゃ', shu: 'しゅ', sho: 'しょ', sya: 'しゃ', syu: 'しゅ', syo: 'しょ',
  cha: 'ちゃ', chu: 'ちゅ', cho: 'ちょ', tya: 'ちゃ', tyu: 'ちゅ', tyo: 'ちょ',
  nya: 'にゃ', nyu: 'にゅ', nyo: 'にょ',
  hya: 'ひゃ', hyu: 'ひゅ', hyo: 'ひょ',
  mya: 'みゃ', myu: 'みゅ', myo: 'みょ',
  rya: 'りゃ', ryu: 'りゅ', ryo: 'りょ',
  gya: 'ぎゃ', gyu: 'ぎゅ', gyo: 'ぎょ',
  ja: 'じゃ', ju: 'じゅ', jo: 'じょ', jya: 'じゃ', jyu: 'じゅ', jyo: 'じょ',
  bya: 'びゃ', byu: 'びゅ', byo: 'びょ',
  pya: 'ぴゃ', pyu: 'ぴゅ', pyo: 'ぴょ',
  shi: 'し', chi: 'ち', tsu: 'つ', fu: 'ふ',
  ka: 'か', ki: 'き', ku: 'く', ke: 'け', ko: 'こ',
  sa: 'さ', si: 'し', su: 'す', se: 'せ', so: 'そ',
  ta: 'た', ti: 'ち', tu: 'つ', te: 'て', to: 'と',
  na: 'な', ni: 'に', nu: 'ぬ', ne: 'ね', no: 'の',
  ha: 'は', hi: 'ひ', hu: 'ふ', he: 'へ', ho: 'ほ',
  ma: 'ま', mi: 'み', mu: 'む', me: 'め', mo: 'も',
  ya: 'や', yu: 'ゆ', yo: 'よ',
  ra: 'ら', ri: 'り', ru: 'る', re: 'れ', ro: 'ろ',
  wa: 'わ', wo: 'を', nn: 'ん', "n'": 'ん',
  ga: 'が', gi: 'ぎ', gu: 'ぐ', ge: 'げ', go: 'ご',
  za: 'ざ', zi: 'じ', ji: 'じ', zu: 'ず', ze: 'ぜ', zo: 'ぞ',
  da: 'だ', di: 'ぢ', du: 'づ', de: 'で', do: 'ど',
  ba: 'ば', bi: 'び', bu: 'ぶ', be: 'べ', bo: 'ぼ',
  pa: 'ぱ', pi: 'ぴ', pu: 'ぷ', pe: 'ぺ', po: 'ぽ',
  a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お',
};

export function transliterateRomajiToHiragana(raw: string): string {
  const lower = raw.toLowerCase();
  let i = 0;
  let out = '';
  while (i < lower.length) {
    // Double consonant -> っ
    if (
      i + 1 < lower.length &&
      lower[i] === lower[i + 1] &&
      'bcdfghjklmpqrstvwxyz'.includes(lower[i]) &&
      lower[i] !== 'n'
    ) {
      out += 'っ';
      i += 1;
      continue;
    }
    const three = lower.slice(i, i + 3);
    if (ROMAJI_TABLE[three]) {
      out += ROMAJI_TABLE[three];
      i += 3;
      continue;
    }
    const two = lower.slice(i, i + 2);
    if (ROMAJI_TABLE[two]) {
      out += ROMAJI_TABLE[two];
      i += 2;
      continue;
    }
    const one = lower[i];
    if (ROMAJI_TABLE[one]) {
      out += ROMAJI_TABLE[one];
      i += 1;
      continue;
    }
    if (one === 'n' && i + 1 < lower.length && !'aeiouy'.includes(lower[i + 1])) {
      out += 'ん';
      i += 1;
      continue;
    }
    out += raw[i];
    i += 1;
  }
  return out;
}

// ============================================================================
// 5. CHINESE PINYIN -> HANZI DICTIONARY
// ============================================================================

const PINYIN_MAP: Record<string, string[]> = {
  a: ['啊', '阿', '爱'],
  ai: ['爱', '哎', '矮'],
  an: ['安', '按', '暗'],
  ba: ['吧', '把', '爸', '八'],
  bai: ['白', '百', '拜'],
  ban: ['班', '半', '办'],
  bang: ['棒', '帮', '傍'],
  bao: ['包', '宝', '抱', '好'],
  bei: ['北', '杯', '被'],
  ben: ['本', '笨'],
  bi: ['比', '笔', '必'],
  bian: ['边', '变', '便'],
  bu: ['不', '步', '部'],
  cai: ['才', '菜', '猜'],
  cao: ['草', '操'],
  cha: ['茶', '查', '差'],
  chang: ['长', '常', '唱'],
  chao: ['超', '潮'],
  che: ['车', '撤'],
  cheng: ['成', '城', '程'],
  chi: ['吃', '迟', '持'],
  chong: ['虫', '重', '充'],
  chu: ['出', '初', '处'],
  chuan: ['穿', '船', '传'],
  da: ['大', '打', '答'],
  dai: ['带', '待', '代'],
  dan: ['但', '蛋', '单'],
  dang: ['当', '党'],
  dao: ['到', '道', '刀'],
  de: ['的', '得', '地'],
  deng: ['等', '灯'],
  di: ['地', '第', '低', '弟'],
  dian: ['点', '电', '店'],
  diao: ['掉', '调'],
  ding: ['定', '顶'],
  dong: ['东', '懂', '动'],
  dou: ['都', '豆', '斗'],
  du: ['读', '度', '独'],
  dui: ['对', '队'],
  duo: ['多', '朵'],
  e: ['饿', '鹅', '恶'],
  en: ['嗯', '恩'],
  er: ['二', '儿', '而'],
  fa: ['发', '法'],
  fan: ['饭', '反', '翻'],
  fang: ['放', '房', '方'],
  fei: ['飞', '非', '肥'],
  fen: ['分', '粉', '份'],
  feng: ['风', '封', '疯'],
  fu: ['福', '服', '富', '父'],
  gai: ['该', '改'],
  gan: ['感', '干', '敢'],
  gang: ['刚', '钢'],
  gao: ['高', '告', '搞'],
  ge: ['个', '歌', '哥', '各'],
  gei: ['给'],
  gen: ['跟', '根'],
  geng: ['更', '耕'],
  gong: ['工', '公', '功', '共'],
  gou: ['够', '狗', '购'],
  gu: ['古', '故', '姑'],
  gua: ['瓜', '挂'],
  guai: ['乖', '怪'],
  guan: ['关', '管', '观'],
  guang: ['光', '广'],
  gui: ['贵', '鬼', '归'],
  guo: ['国', '过', '果'],
  ha: ['哈'],
  hai: ['还', '海', '孩'],
  han: ['汉', '寒', '喊'],
  hao: ['好', '号', '豪'],
  he: ['和', '喝', '河', '合'],
  hei: ['黑'],
  hen: ['很', '恨'],
  hong: ['红', '宏', '轰'],
  hou: ['后', '候', '猴'],
  hu: ['虎', '湖', '互', '护'],
  hua: ['花', '话', '画', '华'],
  huai: ['坏', '怀'],
  huan: ['欢', '换', '还'],
  huang: ['黄', '皇', '慌'],
  hui: ['会', '回', '灰'],
  hun: ['婚', '混'],
  huo: ['火', '活', '或'],
  ji: ['机', '几', '极', '记', '鸡'],
  jia: ['家', '加', '假', '价'],
  jian: ['见', '间', '件', '健'],
  jiang: ['讲', '将', '江'],
  jiao: ['叫', '教', '交', '脚'],
  jie: ['姐', '接', '结', '节'],
  jin: ['今', '进', '金', '近'],
  jing: ['京', '经', '精', '静'],
  jiu: ['就', '九', '酒', '久'],
  ju: ['句', '局', '居', '举'],
  jue: ['觉', '决', '绝'],
  jun: ['军', '均'],
  ka: ['卡', '咖'],
  kai: ['开', '凯'],
  kan: ['看', '砍'],
  kang: ['康', '抗'],
  kao: ['考', '靠', '烤'],
  ke: ['可', '课', '科', '客'],
  ken: ['肯'],
  kong: ['空', '控'],
  kou: ['口', '扣'],
  ku: ['哭', '酷', '苦'],
  kua: ['夸', '跨'],
  kuai: ['快', '块'],
  kuan: ['宽', '款'],
  kuang: ['狂', '况'],
  kui: ['亏', '愧'],
  kun: ['困', '昆'],
  kuo: ['扩'],
  la: ['啦', '拉', '辣'],
  lai: ['来', '赖'],
  lan: ['蓝', '懒', '兰'],
  lang: ['浪', '狼'],
  lao: ['老', '劳', '佬'],
  le: ['了', '乐'],
  lei: ['累', '类', '泪'],
  leng: ['冷'],
  li: ['里', '力', '礼', '离', '理'],
  lian: ['脸', '连', '练', '恋'],
  liang: ['两', '亮', '凉'],
  liao: ['聊', '了', '料'],
  lie: ['列', '烈'],
  lin: ['林', '临', '邻'],
  ling: ['零', '灵', '领'],
  liu: ['六', '留', '流'],
  long: ['龙', '笼'],
  lou: ['楼', '漏'],
  lu: ['路', '录', '绿'],
  luan: ['乱'],
  lun: ['论', '轮'],
  luo: ['落', '罗'],
  ma: ['吗', '妈', '马', '嘛'],
  mai: ['买', '卖'],
  man: ['慢', '满'],
  mang: ['忙', '盲'],
  mao: ['猫', '毛', '帽'],
  me: ['么'],
  mei: ['没', '美', '每', '妹'],
  men: ['们', '门'],
  meng: ['梦', '萌', '猛'],
  mi: ['米', '迷', '密'],
  mian: ['面', '棉', '免'],
  miao: ['秒', '妙', '猫'],
  min: ['民', '敏'],
  ming: ['明', '名', '命'],
  mo: ['魔', '摸', '莫'],
  mou: ['某'],
  mu: ['木', '母', '目'],
  na: ['那', '拿', '哪'],
  nai: ['奶', '耐'],
  nan: ['男', '难', '南'],
  nao: ['脑', '闹'],
  ne: ['呢'],
  nei: ['内'],
  neng: ['能'],
  ni: ['你', '泥', '拟', '逆'],
  nihao: ['你好', '妳好'],
  nian: ['年', '念'],
  niang: ['娘'],
  niao: ['鸟'],
  nie: ['捏'],
  nin: ['您'],
  ning: ['宁', '凝'],
  niu: ['牛', '纽'],
  nong: ['农', '弄'],
  nu: ['女', '努', '怒'],
  nuan: ['暖'],
  nuo: ['诺'],
  ou: ['欧', '偶'],
  pa: ['怕', '爬'],
  pai: ['拍', '排', '派'],
  pan: ['盘', '盼'],
  pang: ['胖', '旁'],
  pao: ['跑', '泡'],
  pei: ['陪', '配'],
  pen: ['喷', '盆'],
  peng: ['朋', '碰'],
  pi: ['皮', '啤', '屁'],
  pian: ['片', '骗', '便'],
  piao: ['票', '漂'],
  pin: ['品', '拼'],
  ping: ['平', '瓶', '苹'],
  po: ['破', '婆'],
  pu: ['普', '扑'],
  qi: ['起', '七', '气', '期', '奇'],
  qia: ['恰'],
  qian: ['钱', '前', '千', '签'],
  qiang: ['强', '抢', '墙'],
  qiao: ['桥', '巧', '敲'],
  qie: ['切', '且'],
  qin: ['亲', '琴'],
  qing: ['请', '青', '清', '情', '晴'],
  qiong: ['穷'],
  qiu: ['求', '球', '秋'],
  qu: ['去', '取', '区', '趣'],
  quan: ['全', '权', '劝'],
  que: ['却', '缺', '确'],
  qun: ['群'],
  ran: ['然', '燃'],
  rang: ['让'],
  rao: ['绕'],
  re: ['热'],
  ren: ['人', '认', '任'],
  reng: ['仍', '扔'],
  ri: ['日'],
  rong: ['容', '荣', '融'],
  rou: ['肉', '柔'],
  ru: ['如', '入'],
  ruan: ['软'],
  rui: ['瑞', '锐'],
  run: ['润'],
  ruo: ['若', '弱'],
  sa: ['撒', '洒'],
  sai: ['赛'],
  san: ['三', '散'],
  sang: ['桑'],
  sao: ['扫', '骚'],
  se: ['色'],
  sen: ['森'],
  sha: ['杀', '沙', '傻'],
  shai: ['晒'],
  shan: ['山', '闪', '善'],
  shang: ['上', '商', '伤'],
  shao: ['少', '烧'],
  she: ['社', '设', '蛇'],
  shei: ['谁'],
  shen: ['神', '身', '深', '什'],
  sheng: ['生', '声', '胜', '省'],
  shi: ['是', '十', '时', '事', '实', '师'],
  shou: ['手', '收', '首', '受'],
  shu: ['书', '数', '树', '输'],
  shua: ['刷', '耍'],
  shuai: ['帅', '摔'],
  shuan: ['拴'],
  shuang: ['双', '爽'],
  shui: ['水', '谁', '睡'],
  shun: ['顺'],
  shuo: ['说', '硕'],
  si: ['四', '思', '死', '丝'],
  song: ['送', '松'],
  sou: ['搜'],
  su: ['速', '素', '苏'],
  suan: ['算', '酸'],
  sui: ['岁', '随', '碎'],
  sun: ['损', '孙'],
  suo: ['所', '锁', '缩'],
  ta: ['他', '她', '它', '塔'],
  tai: ['太', '台', '态'],
  tan: ['谈', '叹', '弹'],
  tang: ['糖', '汤', '躺'],
  tao: ['套', '逃', '桃'],
  te: ['特'],
  teng: ['疼'],
  ti: ['体', '提', '题'],
  tian: ['天', '甜', '田'],
  tiao: ['跳', '条', '调'],
  tie: ['铁', '贴'],
  ting: ['听', '停', '挺'],
  tong: ['同', '通', '痛'],
  tou: ['头', '偷', '投'],
  tu: ['图', '土', '兔'],
  tuan: ['团'],
  tui: ['推', '退', '腿'],
  tun: ['吞'],
  tuo: ['脱', '拖', '托'],
  wa: ['哇', '挖', '娃'],
  wai: ['外', '歪'],
  wan: ['晚', '玩', '万', '完'],
  wang: ['王', '忘', '望', '网'],
  wei: ['为', '位', '微', '喂', '未'],
  wen: ['问', '文', '温', '闻'],
  wo: ['我', '握', '窝'],
  woaini: ['我爱你'],
  wu: ['五', '无', '物', '舞', '屋'],
  xi: ['喜', '西', '洗', '系', '戏'],
  xia: ['下', '夏', '吓'],
  xian: ['先', '现', '线', '显'],
  xiang: ['想', '向', '香', '像'],
  xiao: ['小', '笑', '校', '消'],
  xie: ['写', '谢', '鞋', '些'],
  xiexie: ['谢谢', '感谢'],
  xin: ['心', '新', '信', '辛'],
  xing: ['星', '行', '兴', '姓'],
  xiong: ['兄', '胸', '熊'],
  xiu: ['修', '休', '秀'],
  xu: ['需', '许', '续'],
  xuan: ['选', '宣'],
  xue: ['学', '雪', '血'],
  xun: ['寻', '训'],
  ya: ['呀', '压', '鸭', '牙'],
  yan: ['眼', '言', '演', '严'],
  yang: ['样', '阳', '羊', '养'],
  yao: ['要', '药', '摇'],
  ye: ['也', '夜', '爷', '叶'],
  yi: ['一', '以', '已', '意', '医'],
  yin: ['因', '音', '银', '引'],
  ying: ['应', '英', '影', '赢'],
  yong: ['用', '永', '勇'],
  you: ['有', '又', '友', '右', '游'],
  yu: ['与', '雨', '鱼', '语', '遇'],
  yuan: ['元', '远', '愿', '圆', '院'],
  yue: ['月', '越', '约', '乐'],
  yun: ['云', '运', '允'],
  za: ['杂', '砸'],
  zai: ['在', '再', '载'],
  zan: ['赞', '咱'],
  zang: ['脏', '藏'],
  zao: ['早', '造', '糟'],
  ze: ['则', '责'],
  zen: ['怎'],
  zeng: ['增'],
  zha: ['炸', '扎'],
  zhai: ['摘', '窄'],
  zhan: ['站', '战', '展'],
  zhang: ['张', '长', '章', '涨'],
  zhao: ['找', '照', '着'],
  zhe: ['这', '着', '折'],
  zhen: ['真', '针', '镇'],
  zheng: ['正', '整', '证', '争'],
  zhi: ['只', '知', '之', '直', '指'],
  zhong: ['中', '重', '种', '终'],
  zhongguo: ['中国'],
  zhou: ['周', '洲', '粥'],
  zhu: ['主', '住', '猪', '祝', '注'],
  zhua: ['抓'],
  zhuan: ['转', '专'],
  zhuang: ['装', '撞', '状'],
  zhui: ['追'],
  zhun: ['准'],
  zhuo: ['桌', '捉'],
  zi: ['字', '自', '子', '紫'],
  zong: ['总', '宗'],
  zou: ['走', '奏'],
  zu: ['组', '足', '租', '祖'],
  zuan: ['钻'],
  zui: ['最', '嘴', '醉'],
  zun: ['尊'],
  zuo: ['做', '作', '坐', '左', '昨'],
};

export function getPinyinCandidates(pinyinBuffer: string): string[] {
  const clean = pinyinBuffer.toLowerCase().trim();
  if (!clean) return [];
  const list = new Set<string>();
  if (PINYIN_MAP[clean]) {
    PINYIN_MAP[clean].forEach((c) => list.add(c));
  }
  for (const [k, vals] of Object.entries(PINYIN_MAP)) {
    if (k.startsWith(clean) && k !== clean) {
      vals.slice(0, 2).forEach((c) => list.add(c));
      if (list.size >= 8) break;
    }
  }
  return Array.from(list).slice(0, 8);
}

// ============================================================================
// 6. VIETNAMESE TELEX COMBINER
// ============================================================================

const TELEX_TONES: Record<string, Record<string, string>> = {
  s: { a: 'á', ă: 'ắ', â: 'ấ', e: 'é', ê: 'ế', i: 'í', o: 'ó', ô: 'ố', ơ: 'ớ', u: 'ú', ư: 'ứ', y: 'ý' },
  f: { a: 'à', ă: 'ằ', â: 'ầ', e: 'è', ê: 'ề', i: 'ì', o: 'ò', ô: 'ồ', ơ: 'ờ', u: 'ù', ư: 'ừ', y: 'ỳ' },
  r: { a: 'ả', ă: 'ẳ', â: 'ẩ', e: 'ẻ', ê: 'ể', i: 'ỉ', o: 'ỏ', ô: 'ổ', ơ: 'ở', u: 'ủ', ư: 'ử', y: 'ỷ' },
  x: { a: 'ã', ă: 'ẵ', â: 'ẫ', e: 'ẽ', ê: 'ễ', i: 'ĩ', o: 'õ', ô: 'ỗ', ơ: 'ỡ', u: 'ũ', ư: 'ữ', y: 'ỹ' },
  j: { a: 'ạ', ă: 'ặ', â: 'ậ', e: 'ẹ', ê: 'ệ', i: 'ị', o: 'ọ', ô: 'ộ', ơ: 'ợ', u: 'ụ', ư: 'ự', y: 'ỵ' },
};

export function applyTelexKey(prevChar: string, key: string): { replaceLen: number; text: string } {
  const lowPrev = prevChar.toLowerCase();
  const lowKey = key.toLowerCase();
  const isUpper = prevChar && prevChar === prevChar.toUpperCase() && prevChar !== lowPrev;

  const mapChar = (ch: string) => (isUpper ? ch.toUpperCase() : ch);

  if (lowPrev === 'a' && lowKey === 'a') return { replaceLen: 1, text: mapChar('â') };
  if (lowPrev === 'a' && lowKey === 'w') return { replaceLen: 1, text: mapChar('ă') };
  if (lowPrev === 'e' && lowKey === 'e') return { replaceLen: 1, text: mapChar('ê') };
  if (lowPrev === 'o' && lowKey === 'o') return { replaceLen: 1, text: mapChar('ô') };
  if (lowPrev === 'o' && lowKey === 'w') return { replaceLen: 1, text: mapChar('ơ') };
  if (lowPrev === 'u' && lowKey === 'w') return { replaceLen: 1, text: mapChar('ư') };
  if (lowPrev === 'd' && lowKey === 'd') return { replaceLen: 1, text: mapChar('đ') };

  if (TELEX_TONES[lowKey]?.[lowPrev]) {
    return { replaceLen: 1, text: mapChar(TELEX_TONES[lowKey][lowPrev]) };
  }
  return { replaceLen: 0, text: key };
}

// ============================================================================
// 7. LEARNED WORDS & PREDICTIVE SUGGESTIONS
// ============================================================================

const LEARNED_WORDS_KEY = 'motherland_keyboard_learned_words_v1';

export function recordLearnedWord(langId: string, word: string): void {
  const clean = word.trim();
  if (!clean || clean.length < 2 || clean.length > 36 || clean.includes('[[')) return;
  try {
    const raw = localStorage.getItem(LEARNED_WORDS_KEY);
    const map: Record<string, string[]> = raw ? JSON.parse(raw) : {};
    const existing = Array.isArray(map[langId]) ? map[langId] : [];
    const next = [clean, ...existing.filter((w) => w !== clean)].slice(0, 60);
    map[langId] = next;
    localStorage.setItem(LEARNED_WORDS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage limits
  }
}

const BN_COMMON_WORDS: string[] = Array.from(
  new Set([
    'আমি', 'আমরা', 'আমার', 'আমাকে', 'আমাদের', 'তুমি', 'তোমার', 'তোমাকে', 'তোমরা', 'তোমাদের',
    'আপনি', 'আপনার', 'আপনাকে', 'আপনারা', 'সে', 'তার', 'তারা', 'তিনি', 'ভাই', 'ভাইয়া', 'আপু',
    'বন্ধু', 'বন্ধুরা', 'সবাই', 'সবার', 'সব', 'সবকিছু', 'ভালো', 'ভালোবাসি', 'ভালোবাসা', 'ভালো আছি',
    'কেমন', 'আছো', 'আছেন', 'আছি', 'আছে', 'নাই', 'নেই', 'কি', 'কেন', 'কবে', 'কোথায়', 'কিভাবে',
    'ধন্যবাদ', 'আসসালামু', 'আলাইকুম', 'ওয়ালাইকুম', 'সালাম', 'আলহামদুলিল্লাহ', 'মাশাআল্লাহ', 'ইনশাআল্লাহ',
    'সুবহানাল্লাহ', 'সুন্দর', 'চমৎকার', 'দারুণ', 'অসাধারণ', 'অনেক', 'খুব', 'একদম', 'একটা', 'একটু',
    'কথা', 'করো', 'করছি', 'করছেন', 'করে', 'করব', 'করবো', 'করতে', 'হবে', 'হয়েছে', 'হয়ে', 'হয়',
    'না', 'হ্যাঁ', 'জি', 'হুম', 'ঠিক', 'এই', 'ওই', 'এটা', 'ওটা', 'এখন', 'তখন', 'আজ', 'আজকে',
    'কাল', 'সকাল', 'দুপুর', 'বিকাল', 'সন্ধ্যা', 'রাত', 'শুভ', 'দিন', 'গান', 'ছবি', 'ভিডিও', 'মুভি',
    'নাটক', 'গল্প', 'কবিতা', 'বই', 'বাংলা', 'বাংলাদেশ', 'ঢাকা', 'মাদারল্যান্ড', 'মানুষ', 'জীবন',
    'সময়', 'খাবার', 'পানি', 'চা', 'ভাত', 'বিরিয়ানি', 'যাবো', 'আসো', 'আসবো', 'দেখো', 'দেখি',
    'দেখবো', 'দেখলাম', 'শোনো', 'শুনছি', 'জানি', 'জানিনা', 'বলো', 'বলছি', 'বললাম', 'পারবো', 'পারি',
    'দরকার', 'লাগবে', 'লাগলো', 'লাগে', 'মজার', 'মজা', 'কষ্ট', 'খুশি', 'হাসি', 'কান্না', 'স্বপ্ন',
    'আশা', 'বিশ্বাস', 'প্রতিদিন', 'বৃষ্টি', 'আকাশ', 'নদী', 'ফুল', 'চাঁদ', 'সূর্য', 'পাখি',
    'কমেন্ট', 'লাইক', 'শেয়ার', 'নতুন', 'পুরনো', 'বড়', 'ছোট', 'বেশি', 'কম', 'সহজ', 'কঠিন',
    'সত্যি', 'আসলে', 'কিন্তু', 'তাহলে', 'কারণ', 'তাই', 'জন্য', 'সাথে', 'উপরে', 'নিচে', 'সামনে',
    'পিছনে', 'ভিতরে', 'বাইরে', 'এখানে', 'ওখানে', 'সবসময়', 'আবার', 'কেউ', 'কিছু', 'এখনো', 'কখনো',
  ])
);

const EN_COMMON_WORDS: string[] = [
  'the', 'and', 'you', 'that', 'this', 'with', 'for', 'are', 'have', 'was', 'not', 'but', 'what',
  'all', 'your', 'just', 'like', 'good', 'great', 'nice', 'love', 'awesome', 'amazing', 'cool',
  'wow', 'very', 'really', 'so', 'much', 'thank', 'thanks', 'hello', 'hey', 'hi', 'welcome',
  'please', 'sorry', 'yes', 'no', 'okay', 'ok', 'sure', 'fine', 'well', 'best', 'better',
  'beautiful', 'wonderful', 'fantastic', 'brilliant', 'super', 'perfect', 'happy', 'funny',
  'video', 'movie', 'music', 'song', 'story', 'photo', 'post', 'comment', 'share', 'follow',
  'watch', 'watching', 'looking', 'doing', 'going', 'coming', 'making', 'trying', 'knowing',
  'think', 'know', 'want', 'need', 'feel', 'see', 'look', 'wait', 'work', 'time', 'today',
  'tonight', 'tomorrow', 'morning', 'afternoon', 'evening', 'night', 'always', 'never', 'maybe',
  'here', 'there', 'where', 'when', 'why', 'how', 'who', 'which', 'because', 'about', 'right',
  'true', 'real', 'really', 'bro', 'friend', 'friends', 'family', 'everyone', 'people', 'world',
  'life', 'home', 'motherland', 'bangladesh', 'dhaka', 'india', 'cheers', 'congrats', 'respect',
  'keep', 'going', 'stay', 'safe', 'enjoy', 'favorite', 'favourite', 'episode', 'part', 'next',
];

const HI_COMMON_WORDS: string[] = [
  'नमस्ते', 'नमस्कार', 'धन्यवाद', 'शुक्रिया', 'भारत', 'इंडिया', 'कैसे', 'कैसे हो', 'क्या', 'क्यों',
  'कहाँ', 'कब', 'आप', 'तुम', 'मैं', 'हम', 'मेरा', 'तुम्हारा', 'अच्छा', 'बहुत', 'बढ़िया', 'सुंदर',
  'प्यार', 'दिल', 'दोस्त', 'भाई', 'बहन', 'जी', 'हाँ', 'नहीं', 'ठीक', 'सुबह', 'शाम', 'रात',
  'शुभ', 'दिन', 'वीडियो', 'गाना', 'फिल्म', 'कहानी', 'खूबसूरत', 'शानदार', 'मस्त', 'जबरदस्त',
];

const NEXT_WORD_BIGRAMS: Record<string, string[]> = {
  // Bangla next-word predictions
  'আমি': ['ভালো', 'তোমাকে', 'এখন', 'আছি', 'দেখছি', 'বলছি'],
  'আমরা': ['সবাই', 'বাংলাদেশি', 'একসাথে', 'ভালো', 'করবো', 'আছি'],
  'আমার': ['ভালো', 'প্রিয়', 'সোনার', 'বন্ধু', 'মনে', 'কাছে'],
  'তুমি': ['কেমন', 'কোথায়', 'কি', 'খুব', 'আমার', 'এখন'],
  'তোমার': ['সাথে', 'জন্য', 'কথা', 'ভালো', 'ছবি', 'ভিডিও'],
  'আপনি': ['কেমন', 'কোথায়', 'খুব', 'দয়া', 'কি', 'এখন'],
  'আপনার': ['ভিডিও', 'কথা', 'জন্য', 'সাথে', 'অনেক', 'কাজ'],
  'কেমন': ['আছো', 'আছেন', 'লাগলো', 'হয়েছে', 'আছে', 'চলছে'],
  'অনেক': ['সুন্দর', 'ভালো', 'ধন্যবাদ', 'মজার', 'দারুণ', 'কষ্ট'],
  'খুব': ['সুন্দর', 'ভালো', 'মজার', 'দারুণ', 'অসাধারণ', 'ভালোবাসি'],
  'একদম': ['ঠিক', 'সত্যি', 'অসাধারণ', 'সুন্দর', 'মজার', 'দারুণ'],
  'ভালো': ['আছি', 'লাগলো', 'হয়েছে', 'থাকো', 'থাকবেন', 'কথা'],
  'এই': ['ভিডিও', 'গানটা', 'মুভিটা', 'পোস্ট', 'কথা', 'জিনিস'],
  'কি': ['হয়েছে', 'করছো', 'খবর', 'সুন্দর', 'ব্যাপার', 'বলবো'],
  'সবাই': ['কেমন', 'মিলে', 'ভালো', 'আসসালামু', 'দেখো', 'শোনো'],
  'শুভ': ['সকাল', 'রাত্রি', 'সন্ধ্যা', 'জন্মদিন', 'দিন', 'বিকাল'],
  'আসসালামু': ['আলাইকুম', 'আলাইকুম ভাই', 'আলাইকুম সবাই'],
  'ওয়ালাইকুম': ['আসসালাম', 'সালাম'],
  'জয়': ['বাংলা', 'বাংলাদেশ'],
  // English next-word predictions
  'i': ['am', 'love', 'like', 'think', 'want', 'really'],
  'you': ['are', 'look', 'did', 'have', 'want', 'know'],
  'thank': ['you', 'you so much', 'you bro', 'goodness'],
  'thanks': ['a lot', 'so much', 'for', 'bro', 'everyone'],
  'how': ['are', 'is', 'was', 'much', 'did', 'about'],
  'this': ['is', 'video', 'movie', 'looks', 'was', 'song'],
  'that': ['is', 'was', 'looks', 'sounds', 'means', 'one'],
  'very': ['nice', 'good', 'cool', 'beautiful', 'amazing', 'interesting'],
  'so': ['good', 'nice', 'cool', 'happy', 'much', 'true'],
  'good': ['morning', 'night', 'evening', 'job', 'work', 'vibes'],
  'what': ['a', 'is', 'are', 'do', 'about', 'happened'],
  'love': ['this', 'it', 'you', 'the', 'from', 'bangladesh'],
  'great': ['video', 'work', 'job', 'post', 'movie', 'music'],
  'awesome': ['video', 'work', 'post', 'job', 'song', 'vibes'],
};

export function getSuggestionsForContext(
  lang: KeyboardLanguage,
  activeBuffer: string,
  precedingWord: string,
  previousCommittedWord = ''
): string[] {
  const prevKey = previousCommittedWord.trim().replace(/[.,!?।]+$/, '').toLowerCase();
  const bigramNext = (NEXT_WORD_BIGRAMS[previousCommittedWord.trim()] || NEXT_WORD_BIGRAMS[prevKey] || []);

  if (lang.scriptMode === 'avro-bn') {
    if (activeBuffer) {
      return getAvroSuggestions(activeBuffer);
    }
    const cleanPrefix = precedingWord.trim();
    if (cleanPrefix) {
      const latinAttempt = /^[a-zA-Z]+$/.test(cleanPrefix) ? getAvroSuggestions(cleanPrefix) : [];
      const bnPrefixMatches = BN_COMMON_WORDS.filter((w) => w.startsWith(cleanPrefix));
      const bnContainsMatches =
        bnPrefixMatches.length < 4
          ? BN_COMMON_WORDS.filter((w) => !w.startsWith(cleanPrefix) && w.includes(cleanPrefix))
          : [];
      const merged = Array.from(
        new Set([...latinAttempt, ...bnPrefixMatches, ...bnContainsMatches])
      );
      if (merged.length > 0) return merged.slice(0, 6);
    }
  }

  if (lang.scriptMode === 'pinyin-zh' && activeBuffer) {
    const candidates = getPinyinCandidates(activeBuffer);
    if (candidates.length > 0) return candidates;
  }
  if (lang.scriptMode === 'romaji-ja' && activeBuffer) {
    const kana = transliterateRomajiToHiragana(activeBuffer);
    return Array.from(new Set([kana, ...lang.suggestions])).slice(0, 6);
  }
  if (lang.scriptMode === 'phonetic-hi' && activeBuffer) {
    const hi = transliterateHindiPhonetic(activeBuffer);
    const low = activeBuffer.toLowerCase();
    const hiDictMatches = Object.entries(HI_WORD_OVERRIDES)
      .filter(([k]) => k.startsWith(low))
      .map(([, v]) => v);
    const hiPrefixMatches = hi
      ? HI_COMMON_WORDS.filter((w) => w.startsWith(hi))
      : [];
    return Array.from(
      new Set([hi, ...hiDictMatches, ...hiPrefixMatches, ...HI_COMMON_WORDS, ...lang.suggestions])
    ).slice(0, 6);
  }

  let learned: string[] = [];
  try {
    const raw = localStorage.getItem(LEARNED_WORDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.[lang.id])) learned = parsed[lang.id];
    }
  } catch {
    // ignore
  }

  const extraCorpus =
    lang.code === 'bn'
      ? BN_COMMON_WORDS
      : lang.code.startsWith('en')
      ? EN_COMMON_WORDS
      : lang.code === 'hi'
      ? HI_COMMON_WORDS
      : [];

  const pool = Array.from(new Set([...learned, ...lang.suggestions, ...extraCorpus]));
  const rawPrefix = precedingWord.trim();
  const prefix = rawPrefix.toLowerCase();
  const startsCapital = Boolean(rawPrefix && rawPrefix[0] === rawPrefix[0].toUpperCase() && rawPrefix[0] !== rawPrefix[0].toLowerCase());
  const matchCase = (word: string) =>
    startsCapital && word && /^[a-z]/.test(word) ? word[0].toUpperCase() + word.slice(1) : word;

  if (prefix) {
    const prefixMatches = pool.filter((w) => w.toLowerCase().startsWith(prefix));
    const containsMatches =
      prefixMatches.length < 5
        ? pool.filter((w) => !w.toLowerCase().startsWith(prefix) && w.toLowerCase().includes(prefix))
        : [];
    const combined = Array.from(new Set([...prefixMatches, ...containsMatches]));
    if (combined.length > 0) {
      return combined.slice(0, 6).map(matchCase);
    }
  }

  const idlePool = Array.from(
    new Set([
      ...bigramNext,
      ...learned,
      ...lang.suggestions,
      ...extraCorpus,
    ])
  ).filter((w) => !prevKey || w.toLowerCase() !== prevKey);

  return idlePool.slice(0, 6);
}

// ============================================================================
// 8. REACT-SAFE DOM INPUT & TEXTAREA EDITING HELPERS
// ============================================================================

export type EditableTarget = HTMLInputElement | HTMLTextAreaElement | HTMLElement;

export function isEditableElement(el: Element | null): el is EditableTarget {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.dataset.glassKeyboardIgnore === 'true') return false;
  if (el instanceof HTMLTextAreaElement) {
    return !el.readOnly && !el.disabled;
  }
  if (el instanceof HTMLInputElement) {
    const blocked = new Set([
      'checkbox',
      'radio',
      'range',
      'file',
      'button',
      'submit',
      'reset',
      'color',
      'date',
      'datetime-local',
      'time',
      'month',
      'week',
      'hidden',
    ]);
    return !el.readOnly && !el.disabled && !blocked.has((el.type || 'text').toLowerCase());
  }
  return el.isContentEditable;
}

function setNativeReactValue(el: HTMLInputElement | HTMLTextAreaElement, nextValue: string): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export function getTargetSelectionRange(el: EditableTarget): {
  value: string;
  start: number;
  end: number;
} {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const val = el.value ?? '';
    let start = val.length;
    let end = val.length;
    try {
      if (typeof el.selectionStart === 'number') start = el.selectionStart;
      if (typeof el.selectionEnd === 'number') end = el.selectionEnd;
    } catch {
      // Certain input types (email/number) disallow selectionStart in some browsers
    }
    return { value: val, start, end };
  }
  const text = el.innerText ?? el.textContent ?? '';
  return { value: text, start: text.length, end: text.length };
}

export function replaceSelectionInTarget(
  el: EditableTarget,
  replaceLeftChars: number,
  textToInsert: string
): void {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const { value, start, end } = getTargetSelectionRange(el);
    const safeLeft = Math.max(0, start - Math.max(0, replaceLeftChars));
    const nextValue = value.slice(0, safeLeft) + textToInsert + value.slice(end);
    const nextCaret = safeLeft + textToInsert.length;
    setNativeReactValue(el, nextValue);
    try {
      el.setSelectionRange(nextCaret, nextCaret);
    } catch {
      // Ignore input types without selectionRange
    }
    return;
  }

  // contentEditable fallback
  el.focus();
  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0) {
    const range = sel.getRangeAt(0);
    if (replaceLeftChars > 0 && range.startContainer.nodeType === Node.TEXT_NODE) {
      const node = range.startContainer as Text;
      const offset = range.startOffset;
      const from = Math.max(0, offset - replaceLeftChars);
      range.setStart(node, from);
    }
    range.deleteContents();
    const textNode = document.createTextNode(textToInsert);
    range.insertNode(textNode);
    range.setStartAfter(textNode);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  } else {
    el.textContent = (el.textContent || '') + textToInsert;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

export function deleteBeforeCaretInTarget(el: EditableTarget): string {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const { value, start, end } = getTargetSelectionRange(el);
    if (start !== end) {
      const next = value.slice(0, start) + value.slice(end);
      setNativeReactValue(el, next);
      try {
        el.setSelectionRange(start, start);
      } catch {
        // ignore
      }
      return '';
    }
    if (start <= 0) return '';

    // Delete full [[fire:...]] token cleanly as a single unit if right at end of token
    const leftSlice = value.slice(0, start);
    const fireMatch = leftSlice.match(/\[\[fire:[a-z0-9_]+\]\]$/i);
    if (fireMatch) {
      const cutFrom = start - fireMatch[0].length;
      setNativeReactValue(el, value.slice(0, cutFrom) + value.slice(end));
      try {
        el.setSelectionRange(cutFrom, cutFrom);
      } catch {
        // ignore
      }
      return fireMatch[0];
    }

    // Grapheme-safe single character deletion (handles multi-codepoint emojis)
    const chars = Array.from(leftSlice);
    const removed = chars.pop() || '';
    const updatedLeft = chars.join('');
    setNativeReactValue(el, updatedLeft + value.slice(end));
    try {
      el.setSelectionRange(updatedLeft.length, updatedLeft.length);
    } catch {
      // ignore
    }
    return removed;
  }

  // contentEditable
  const cur = el.textContent || '';
  if (!cur) return '';
  const chars = Array.from(cur);
  const removed = chars.pop() || '';
  el.textContent = chars.join('');
  el.dispatchEvent(new Event('input', { bubbles: true }));
  return removed;
}

export function moveTargetCaret(el: EditableTarget, delta: number): void {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
  const { value, start } = getTargetSelectionRange(el);
  const next = Math.max(0, Math.min(value.length, start + delta));
  try {
    el.setSelectionRange(next, next);
  } catch {
    // ignore
  }
}

export function triggerEnterInTarget(el: EditableTarget): void {
  if (el instanceof HTMLTextAreaElement) {
    replaceSelectionInTarget(el, 0, '\n');
    return;
  }
  el.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true })
  );
  el.dispatchEvent(
    new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true })
  );
  if (el instanceof HTMLInputElement && el.form) {
    try {
      el.form.requestSubmit();
    } catch {
      // ignore
    }
  }
}
