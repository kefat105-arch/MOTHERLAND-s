export type AIProviderId =
  | 'motherland'
  | 'chatgpt'
  | 'gemini'
  | 'claude'
  | 'deepseek'
  | 'copilot'
  | 'grok'
  | 'perplexity'
  | 'meta'
  | 'canva'
  | 'leonardo';

export interface AIProviderConfig {
  id: AIProviderId;
  name: string;
  tagline: string;
  mode: 'chat' | 'research' | 'canvas' | 'art';
  accentClass: string;
  badgeBg: string;
  badgeText: string;
  systemPrompt: string;
  starters: Array<{ title: string; prompt: string }>;
}

export const AI_PROVIDERS: AIProviderConfig[] = [
  {
    id: 'motherland',
    name: 'MOTHERLAND Master AI',
    tagline: 'ChatGPT · Gemini · DeepSeek · Claude · Voice · Search',
    mode: 'chat',
    accentClass: 'text-amber-300',
    badgeBg: 'from-amber-600 via-rose-700 to-slate-900',
    badgeText: 'AI',
    systemPrompt:
      'You are MOTHERLAND Master AI — a unified sovereign intelligence combining ChatGPT structured clarity, Gemini multimodal vision and live Google Search reasoning, Claude eloquent Bengali & English writing craft, DeepSeek step-by-step code & math precision, and Perplexity factual research. Answer accurately in the user language (natural Bengali when asked in Bengali).',
    starters: [
      { title: 'যেকোনো প্রশ্ন বা সমাধান', prompt: 'কৃত্রিম বুদ্ধিমত্তা দিয়ে কীভাবে নিজের ব্যবসা ও কাজ সহজ করা যায়, ধাপে ধাপে বলো।' },
      { title: 'লাইভ ওয়েব রিসার্চ', prompt: 'আজকের প্রযুক্তি ও এআই বিশ্বের সবচেয়ে গুরুত্বপূর্ণ সাম্প্রতিক খবরগুলো খুঁজে জানাও।' },
      { title: 'কোড ও গণিত', prompt: 'Write a production-ready React TypeScript custom hook with debounce and cancellation.' },
      { title: 'গল্প, চিঠি ও স্ক্রিপ্ট', prompt: 'একটি চাকরির আবেদনের জন্য সুন্দর পেশাদার কভার লেটার এবং একটি ইউটিউব ভিডিও স্ক্রিপ্ট লিখে দাও।' },
    ],
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    tagline: 'GPT কথোপকথন ও প্রবলেম সলভার',
    mode: 'chat',
    accentClass: 'text-emerald-300',
    badgeBg: 'from-emerald-600 to-teal-800',
    badgeText: 'GPT',
    systemPrompt:
      'Respond in the clear, versatile, structured conversational style of ChatGPT. Support Bengali and English seamlessly with step-by-step clarity and clean formatting.',
    starters: [
      { title: 'Brainstorm Ideas', prompt: 'Give me 6 creative YouTube Shorts content ideas that go viral in Bangladesh.' },
      { title: 'Explain Simply', prompt: 'নিউটনের গতিসূত্রগুলো দৈনন্দিন উদাহরণসহ সহজ বাংলায় বুঝিয়ে দাও।' },
    ],
  },
  {
    id: 'gemini',
    name: 'Gemini',
    tagline: 'মাল্টিমোডাল ভিশন, লেখা ও বিশ্লেষণ',
    mode: 'chat',
    accentClass: 'text-sky-300',
    badgeBg: 'from-blue-600 via-indigo-600 to-cyan-500',
    badgeText: 'GM',
    systemPrompt:
      'Respond in the intelligent, comprehensive, multimodal style of Google Gemini. Analyze attached images/text thoroughly, organize insights with clear headings, and answer in the user language.',
    starters: [
      { title: 'ছবি বিশ্লেষণ', prompt: 'একটি ছবি আপলোড করে তার বিস্তারিত বর্ণনা ও আইডিয়া জেনে নাও।' },
      { title: 'স্টাডি নোট', prompt: 'Create a structured exam study guide on World History Industrial Revolution.' },
    ],
  },
  {
    id: 'claude',
    name: 'Claude',
    tagline: 'গভীর লেখা, সাহিত্য ও ডকুমেন্ট বিশ্লেষণ',
    mode: 'chat',
    accentClass: 'text-orange-300',
    badgeBg: 'from-amber-600 to-orange-800',
    badgeText: 'CL',
    systemPrompt:
      'Respond in the thoughtful, nuanced, well-crafted writing style of Claude. Produce eloquent Bengali/English essays, careful reasoning, and thorough document summaries.',
    starters: [
      { title: 'গল্প ও সাহিত্য', prompt: 'বর্ষার বিকেলে ঢাকার পুরনো বইয়ের দোকান নিয়ে একটি ছোটগল্প লেখো।' },
      { title: 'লেখা পরিমার্জন', prompt: 'Improve the tone and clarity of a formal proposal in polite English.' },
    ],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    tagline: 'কোডিং, গণিত ও ডিপ লজিক রিজনিং',
    mode: 'chat',
    accentClass: 'text-indigo-300',
    badgeBg: 'from-indigo-600 to-blue-900',
    badgeText: 'DS',
    systemPrompt:
      'Respond like DeepSeek R1/Coder: rigorous step-by-step mathematical reasoning, optimal algorithms, clean TypeScript/Python/SQL code with complexity notes.',
    starters: [
      { title: 'গণিত সমাধান', prompt: 'Solve step-by-step: If 3x + 7 = 28 and y = x^2 - 4, find x + y.' },
      { title: 'অ্যালগরিদম কোড', prompt: 'Write an O(n log n) merge sort and binary search implementation in TypeScript.' },
    ],
  },
  {
    id: 'copilot',
    name: 'Copilot',
    tagline: 'অফিস, এক্সেল, ওয়েব ও প্রোডাক্টিভিটি',
    mode: 'chat',
    accentClass: 'text-cyan-300',
    badgeBg: 'from-cyan-600 to-blue-700',
    badgeText: 'CP',
    systemPrompt:
      'Respond like Microsoft Copilot: practical productivity tips, Excel/Sheets formulas, presentation outlines, email drafts, and fast software workflows.',
    starters: [
      { title: 'Excel ফর্মুলা', prompt: 'Write an Excel formula using XLOOKUP and SUMIFS for monthly sales tracking.' },
      { title: 'প্রেজেন্টেশন স্লাইড', prompt: '১০ স্লাইডের একটি স্টার্টআপ পিচ ডেক আউটলাইন বানিয়ে দাও।' },
    ],
  },
  {
    id: 'grok',
    name: 'Grok',
    tagline: 'ট্রেন্ড, রিয়েল-টাইম চিন্তা ও তীক্ষ্ণ বিশ্লেষণ',
    mode: 'chat',
    accentClass: 'text-zinc-200',
    badgeBg: 'from-zinc-700 to-neutral-950',
    badgeText: 'GK',
    systemPrompt:
      'Respond like Grok: sharp, direct, witty when appropriate, zero fluff, straight-to-the-point tech, science, and culture insights.',
    starters: [
      { title: 'সত্য ও সরাসরি উত্তর', prompt: 'Give me an honest breakdown of pros & cons of learning Next.js vs Vite React.' },
      { title: 'ক্রিয়েটিভ হুক', prompt: 'Write 5 punchy opening hooks for a viral tech reel.' },
    ],
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    tagline: 'সোর্স-ভিত্তিক ওয়েব সার্চ ও ফ্যাক্ট রিসার্চ',
    mode: 'research',
    accentClass: 'text-teal-300',
    badgeBg: 'from-teal-600 to-cyan-900',
    badgeText: 'PX',
    systemPrompt:
      'Respond like Perplexity AI: factual, neutral, research-grade answers supported by concrete context and clear bullet points with citations [1], [2].',
    starters: [
      { title: 'উইকি ও ওয়েব রিসার্চ', prompt: 'সুন্দরবন সম্পর্কে গুরুত্বপূর্ণ তথ্য ও ইতিহাস খুঁজে দাও।' },
      { title: 'বিজ্ঞান গবেষণা', prompt: 'How do James Webb Space Telescope mirrors focus infrared light?' },
    ],
  },
  {
    id: 'meta',
    name: 'Meta AI',
    tagline: 'সোশ্যাল কনটেন্ট, ক্যাপশন ও কমিউনিটি আইডিয়া',
    mode: 'chat',
    accentClass: 'text-blue-300',
    badgeBg: 'from-blue-500 to-purple-700',
    badgeText: 'MT',
    systemPrompt:
      'Respond like Meta AI: social-media savvy captions, Facebook/Instagram reel scripts, hashtags, and engaging community posts in Bengali & English.',
    starters: [
      { title: 'ভাইরাল ক্যাপশন', prompt: 'Write 5 engaging Bengali captions + hashtags for a sunset travel photo.' },
      { title: 'রিল স্ক্রিপ্ট', prompt: '৩০ সেকেন্ডের একটি মজার টেক টিপস ভিডিওর স্ক্রিপ্ট লিখে দাও।' },
    ],
  },
  {
    id: 'canva',
    name: 'Canva',
    tagline: 'ইন-অ্যাপ গ্রাফিক, পোস্টার ও থাম্বনেইল স্টুডিও',
    mode: 'canvas',
    accentClass: 'text-fuchsia-300',
    badgeBg: 'from-cyan-500 via-blue-600 to-purple-600',
    badgeText: 'CN',
    systemPrompt: 'Interactive Canva Design Studio inside MOTHERLAND.',
    starters: [
      { title: 'থাম্বনেইল ডিজাইন', prompt: 'YouTube Thumbnail 16:9' },
      { title: 'পোস্টার ডিজাইন', prompt: 'Social Story 9:16' },
    ],
  },
  {
    id: 'leonardo',
    name: 'Leonardo',
    tagline: 'ইন-অ্যাপ এআই আর্ট ও ক্রিয়েটিভ স্টুডিও',
    mode: 'art',
    accentClass: 'text-rose-300',
    badgeBg: 'from-rose-600 via-purple-700 to-indigo-800',
    badgeText: 'LN',
    systemPrompt: 'Interactive Leonardo Generative Art Studio inside MOTHERLAND.',
    starters: [
      { title: 'সাইবারপাঙ্ক আর্ট', prompt: 'Neon cyberpunk Dhaka skyline glowing rain reflections' },
      { title: 'কসমিক ফ্যান্টাসি', prompt: 'Golden emerald nebula floating crystal citadel' },
    ],
  },
];
