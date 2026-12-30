export type ClassLevelId =
  | 'auto'
  | 'class_1_5'
  | 'class_6_8'
  | 'ssc_9_10'
  | 'hsc_11_12'
  | 'international';

export type TeacherPersonaId = 'mahbuba' | 'tasnim' | 'farhana';

export interface TeacherPersona {
  id: TeacherPersonaId;
  name: string;
  englishName: string;
  title: string;
  credentials: string;
  specialty: string;
  voiceName: 'Kore' | 'Zephyr';
  glasses: boolean;
  outfitColor: number;
  accentHex: string;
  modelUrl: string;
  greetingBn: string;
}

export const TEACHER_PERSONAS: TeacherPersona[] = [
  {
    id: 'mahbuba',
    name: 'মাহবুবা ম্যাডাম',
    englishName: 'Mahbuba Madam',
    title: 'Senior Lecturer · Physics & Mathematics',
    credentials: 'B.Sc. Hons, M.Sc. Physics · BCS Education Cadre',
    specialty: 'পদার্থবিজ্ঞান, গণিত ও সৃজনশীল (CQ) স্পেশালিস্ট',
    voiceName: 'Kore',
    glasses: true,
    outfitColor: 0x7c1d3d,
    accentHex: '#be185d',
    modelUrl: '/models/brunette.glb',
    greetingBn:
      'আসসালামু আলাইকুম! আমি মাহবুবা ম্যাডাম। আজ কোন বিষয় বা অধ্যায়টা একদম বেসিক থেকে শুরু করব বলো?',
  },
  {
    id: 'tasnim',
    name: 'তাসনিম ম্যাডাম',
    englishName: 'Tasnim Madam',
    title: 'Senior Lecturer · Chemistry & Biology',
    credentials: 'M.Sc. Dhaka Univ. · BCS Education Cadre',
    specialty: 'রসায়ন, জীববিজ্ঞান ও মেডিকেল/বোর্ড প্রস্তুতি',
    voiceName: 'Kore',
    glasses: true,
    outfitColor: 0x0f5e59,
    accentHex: '#0d9488',
    modelUrl: '/models/brunette.glb',
    greetingBn:
      'হ্যালো! আমি তাসনিম ম্যাডাম। রসায়ন বা জীববিজ্ঞানের যেকোনো কঠিন টপিক বলো, চিত্র এঁকে সহজ করে দিচ্ছি।',
  },
  {
    id: 'farhana',
    name: 'ফারহানা ম্যাডাম',
    englishName: 'Farhana Madam',
    title: 'Senior Lecturer · English & ICT',
    credentials: 'M.A. English, M.Sc. CSE · Senior Lecturer',
    specialty: 'ইংরেজি গ্রামার, আইসিটি, কোডিং ও ভোকাবুলারি',
    voiceName: 'Kore',
    glasses: true,
    outfitColor: 0x312e81,
    accentHex: '#4f46e5',
    modelUrl: '/models/michelle.glb',
    greetingBn:
      'স্বাগতম! আমি ফারহানা ম্যাডাম। ইংরেজি, আইসিটি বা কোডিংয়ের কোন অংশটা শিখবে আজ?',
  },
];

export interface ClassLevelOption {
  id: ClassLevelId;
  label: string;
  shortLabel: string;
}

export const CLASS_LEVEL_OPTIONS: ClassLevelOption[] = [
  { id: 'auto', label: 'স্বয়ংক্রিয় (সব শ্রেণি ও বিষয়)', shortLabel: 'Auto' },
  { id: 'class_1_5', label: 'প্রাথমিক (Class 1–5)', shortLabel: 'Class 1-5' },
  { id: 'class_6_8', label: 'মাধ্যমিক (Class 6–8 / JSC)', shortLabel: 'Class 6-8' },
  { id: 'ssc_9_10', label: 'SSC (Class 9–10 · বিজ্ঞান/মানবিক/ব্যবসায়)', shortLabel: 'SSC 9-10' },
  { id: 'hsc_11_12', label: 'HSC (Class 11–12 · বোর্ড ও ভর্তি)', shortLabel: 'HSC 11-12' },
  { id: 'international', label: 'O/A Level · IELTS · Coding & Skill', shortLabel: 'International' },
];

export const CLASSROOM_SUBJECTS: string[] = [
  'সব বিষয় (All Subjects)',
  'পদার্থবিজ্ঞান (Physics)',
  'গণিত ও উচ্চতর গণিত (Math)',
  'রসায়ন (Chemistry)',
  'জীববিজ্ঞান (Biology)',
  'ইংরেজি (English)',
  'আইসিটি ও প্রোগ্রামিং (ICT & Code)',
  'বাংলাদেশ ও বিশ্বপরিচয় / ভূগোল',
];

export interface QuickStudyTopic {
  title: string;
  prompt: string;
  subject: string;
}

export const QUICK_STUDY_TOPICS: QuickStudyTopic[] = [
  {
    title: 'প্রাস ও গতি (Projectile Motion)',
    subject: 'পদার্থবিজ্ঞান (Physics)',
    prompt:
      'ম্যাডাম, প্রাস (Projectile Motion) কী, আনুভূমিক পাল্লা ও সর্বাধিক উচ্চতার সূত্রগুলো স্মার্টবোর্ডে এনিমেশনসহ ধাপে ধাপে বুঝিয়ে দিন।',
  },
  {
    title: 'পিথাগোরাসের উপপাদ্য',
    subject: 'গণিত ও উচ্চতর গণিত (Math)',
    prompt:
      'ম্যাডাম, পিথাগোরাসের উপপাদ্য চিত্রসহ একদম সহজ করে প্রমাণ ও CQ ট্রিক বুঝিয়ে দিন।',
  },
  {
    title: 'সালোকসংশ্লেষণ ও উদ্ভিদ কোষ',
    subject: 'জীববিজ্ঞান (Biology)',
    prompt:
      'ম্যাডাম, সালোকসংশ্লেষণ প্রক্রিয়া রঙিন চিত্র এঁকে বাংলায় বুঝিয়ে দিন এবং বোর্ডের সৃজনশীল প্রশ্ন দেখান।',
  },
  {
    title: 'ইংরেজি Tense & Voice',
    subject: 'ইংরেজি (English)',
    prompt:
      'ম্যাডাম, বাংলা উদাহরণসহ Tense এবং Active-Passive Voice এর শর্টকাট নিয়ম বোর্ডে লিখে বুঝান।',
  },
  {
    title: 'HTML, CSS ও Python কোড',
    subject: 'আইসিটি ও প্রোগ্রামিং (ICT & Code)',
    prompt:
      'ম্যাডাম, পাইথনে ফাংশন ও লুপের একটি প্রোগ্রাম বোর্ডে লিখে কপি করার কার্ডসহ বুঝিয়ে দিন।',
  },
  {
    title: 'বাংলাদেশ ও বিশ্ব মানচিত্র',
    subject: 'বাংলাদেশ ও বিশ্বপরিচয় / ভূগোল',
    prompt:
      'ম্যাডাম, গুগল ম্যাপে ঢাকা থেকে কক্সবাজারের দূরত্ব ও রাস্তা দেখান।',
  },
];
