import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { translateSingleDirect } from './translationService';
import { isMotherlandServerAvailable } from './offlineVideoEngine';

export type VideoVoiceLanguage = 'bn' | 'hi' | 'original';
export type DetectedVideoSourceLang = 'bn' | 'hi' | 'other';
export type VideoVoiceGender = 'male' | 'female';
export type VideoVoiceAgeGroup = 'child' | 'young' | 'adult' | 'elder';
export type VideoVoiceTone = 'deep' | 'medium' | 'light';
export type VideoVoiceEmotion =
  | 'neutral'
  | 'happy'
  | 'laugh'
  | 'sad'
  | 'cry'
  | 'excited'
  | 'angry'
  | 'whisper'
  | 'sigh';

export interface TranscriptSegment {
  startSec: number;
  endSec: number;
  originalText: string;
  translatedText: string;
  gender?: VideoVoiceGender;
  ageGroup?: VideoVoiceAgeGroup;
  voiceTone?: VideoVoiceTone;
  speakerId?: number;
  emotion?: VideoVoiceEmotion;
  breathBefore?: boolean;
  wordsPerSec?: number;
  audioVerifiedGender?: boolean;
}

export interface TranscriptPayload {
  hasTimestampedCaptions: boolean;
  hasSpeech?: boolean;
  isMusicVideo?: boolean;
  sourceLang: string;
  spokenLanguage?: string;
  detectedSourceLang?: DetectedVideoSourceLang;
  detectedGender?: VideoVoiceGender;
  targetLang: 'bn' | 'hi';
  chunkStartSec?: number;
  chunkEndSec?: number;
  hasMoreChunks?: boolean;
  durationSec?: number;
  fetchedWindows?: Array<[number, number]>;
  segments: TranscriptSegment[];
}

interface LiveAcousticProfile {
  gender: VideoVoiceGender;
  ageGroup: VideoVoiceAgeGroup;
  voiceTone: VideoVoiceTone;
  speakerId: number;
}

const LANG_STORAGE_KEY = 'motherland_video_voice_lang_map_v2';
const GENDER_STORAGE_KEY = 'motherland_video_voice_gender_map_v1';
const LANGUAGE_CHANGE_EVENT = 'motherland:video-voice-lang';
const SOURCE_LANG_CHANGE_EVENT = 'motherland:video-source-lang';
const GENDER_CHANGE_EVENT = 'motherland:video-voice-gender';
const MAX_STORED_PREFS = 250;

// Runtime caches & registries
const transcriptCache = new Map<string, TranscriptPayload>();
const transcriptInflight = new Map<string, Promise<TranscriptPayload | null>>();
const chunkFetchInflight = new Map<string, Promise<boolean>>();
const windowTranslateInflight = new Set<string>();
const ttsBlobUrlCache = new Map<string, string>();
const ttsArrayBufferCache = new Map<string, ArrayBuffer>();
const ttsDurationCache = new Map<string, number>();
const ttsInflight = new Map<string, Promise<string | null>>();
const ytAudioStreamCache = new Map<string, string | null>();
const detectedSourceLangMap = new Map<string, DetectedVideoSourceLang>();
const detectedGenderMap = new Map<string, VideoVoiceGender>();

function setBoundedMapEntry<K, V>(map: Map<K, V>, key: K, value: V, maxEntries: number): void {
  if (map.has(key)) {
    map.delete(key);
  }
  while (map.size >= maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
  map.set(key, value);
}

let cachedBrowserCorsHosts: { hosts: string[]; expiresAt: number } = {
  hosts: [
    'https://yt.chocolatemoo53.com',
    'https://inv.nadeko.net',
    'https://invidious.nerdvpn.de',
    'https://inv.tux.pizza',
  ],
  expiresAt: 0,
};

// Global single-speaker audio coordinator (clean studio output + guaranteed autoplay unlock)
let activeOwnerId: string | null = null;
let sharedAudioEl: HTMLAudioElement | null = null;
let dubPlaybackCtx: AudioContext | null = null;
let activeBufferSource: AudioBufferSourceNode | null = null;
let audioGestureUnlocked = false;
let audioUnlockListenersInstalled = false;
let activeUtteranceToken = 0;

function getOrCreateDubPlaybackContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (dubPlaybackCtx) return dubPlaybackCtx;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    dubPlaybackCtx = new AudioCtx();
    return dubPlaybackCtx;
  } catch {
    return null;
  }
}

export function unlockVideoDubbingAudio(): void {
  if (typeof window === 'undefined') return;
  audioGestureUnlocked = true;
  const ctx = getOrCreateDubPlaybackContext();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  const el = getOrCreateSharedAudio();
  if (el && !el.src) {
    // Prime HTMLAudio element on genuine user gesture without audible sound
    try {
      el.muted = false;
    } catch {
      // ignore
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('motherland:audio-unlocked'));
  }
}

function installGlobalAudioUnlockListeners(): void {
  if (typeof window === 'undefined' || audioUnlockListenersInstalled) return;
  audioUnlockListenersInstalled = true;
  const onGesture = () => {
    audioGestureUnlocked = true;
    const ctx = getOrCreateDubPlaybackContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    window.dispatchEvent(new CustomEvent('motherland:audio-unlocked'));
  };
  window.addEventListener('pointerdown', onGesture, { capture: true, passive: true });
  window.addEventListener('touchstart', onGesture, { capture: true, passive: true });
  window.addEventListener('click', onGesture, { capture: true, passive: true });
  window.addEventListener('keydown', onGesture, { capture: true, passive: true });
}

installGlobalAudioUnlockListeners();

function readStorageMap<T extends string>(key: string): Record<string, T> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStorageMap<T extends string>(key: string, map: Record<string, T>): void {
  if (typeof window === 'undefined') return;
  try {
    const keys = Object.keys(map);
    if (keys.length > MAX_STORED_PREFS) {
      const trimmed: Record<string, T> = {};
      for (const k of keys.slice(keys.length - MAX_STORED_PREFS)) {
        trimmed[k] = map[k];
      }
      localStorage.setItem(key, JSON.stringify(trimmed));
      return;
    }
    localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function hasManualVideoVoiceGender(dubKey?: string | null): boolean {
  const cleanKey = String(dubKey || '').trim();
  if (!cleanKey) return false;
  const manual = readStorageMap<VideoVoiceGender>(GENDER_STORAGE_KEY)[cleanKey];
  return manual === 'male' || manual === 'female';
}

const NON_SPEECH_STAGE_TOKEN_RE_CLIENT = /^(?:(?:music|background\s*music|bgm|song|singing|music\s*playing|music\s*plays|remix|dj\s*remix|meme|meme\s*sound|sound|sound\s*effect|sfx|audio|instrumental|applause|clapping|laughter|laughing|cheering|inaudible|silence|groans?|sighs?|gasps?|crying|sobbing|whispering|মিউজিক|ব্যাকগ্রাউন্ড\s*মিউজিক|গান|সংগীত|সঙ্গীত|রিমিক্স|মিম|মিম\s*সাউন্ড|সাউন্ড|শব্দ|হাততালি|হাসি|হাহা|म्यूजिक|म्यूज़िक|पार्श्व\s*संगीत|संगीत|गाना|रीमिक्स|मीम|ताली|हंसी|ध्वनि)[\s.।!?,:;~-]*)+$/i;

const TRANSLATION_FAILURE_TEXT_RE_CLIENT = /(?:ট্রান্সলেট\s*করতে\s*পারছি\s*না|অনুবাদ\s*করতে\s*পারছি\s*না|অনুবাদ\s*করা\s*(?:যাচ্ছে|সম্ভব)\s*না|unable\s*to\s*translate|cannot\s*translate|can't\s*translate|could\s*not\s*translate|translation\s*(?:failed|unavailable)|ट्रांसलेट\s*नहीं\s*कर\s*पा\s*रहा|अनुवाद\s*नहीं\s*(?:हो\s*सकता|कर\s*पा))/i;

function sanitizeDubSpeechTextClient(raw: string): string {
  const s = decodeHtmlEntitiesClient(raw)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[♪♫♬🎵🎶]+/g, ' ')
    .replace(/^>>+\s*/g, '')
    .replace(/(?:\[|\(|【|\*)\s*[^\]\)】\*]{0,50}?(?:music|bgm|song|singing|remix|meme|sfx|sound|applause|laughter|laughing|cheering|inaudible|instrumental|woman|man|female|male|girl|boy|child|kid|elder|deep|speaker|মিউজিক|গান|সংগীত|সঙ্গীত|রিমিক্স|মিম|শব্দ|হাততালি|হাসি|म्यूजिक|म्यूज़िक|संगीत|गाना|रीमिक्स|मीम|ताली|हंसी)[^\]\)】\*]{0,50}?(?:\]|\)|】|\*)/gi, ' ')
    .replace(/^([A-Z][a-zA-Z0-9 ._-]{1,22}|Speaker\s*\d+|SPEAKER_\d+)\s*:\s*/i, '')
    .replace(/\[\s*\]|\(\s*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!s || !/[\p{L}\p{N}]/u.test(s)) return '';
  if (NON_SPEECH_STAGE_TOKEN_RE_CLIENT.test(s)) return '';
  if (TRANSLATION_FAILURE_TEXT_RE_CLIENT.test(s)) return '';
  return s;
}

export function isMusicOrSongOrRemixVideo(opts: {
  title?: string;
  description?: string;
  creatorName?: string;
}): boolean {
  const title = String(opts.title || '').trim();
  const creator = String(opts.creatorName || '').trim();
  const desc = String(opts.description || '').slice(0, 600);
  const full = `${title} ${creator} ${desc}`.toLowerCase();

  const spokenShowSignal = /\b(natok|drama|episode|ep\s*\d+|full movie|movie scene|dialogue|vlog|podcast|interview|review|explained|story|short film|comedy|roast|prank|reaction|documentary|tutorial|recipe|news|match|highlights|speech|lecture|sermon|waz|নাটক|পর্ব|ভ্লগ|সাক্ষাৎকার|কমেডি|গল্প|রিভিউ|পডকাস্ট)\b/i.test(title);

  const strongMusicTitleRe =
    /\b(official\s*(?:hd\s*)?(?:music\s*)?video\s*song|official\s*music\s*video|official\s*video\s*song|full\s*(?:video\s*|audio\s*)?song|lyrical\s*(?:video|song)?|lyric\s*video|audio\s*song|video\s*song|music\s*video|cover\s*song|unplugged\s*song|jukebox|audio\s*jukebox|mashup|dj\s*remix|remix\s*song|karaoke|instrumental(?:\s*(?:music|mix|track|version))?|slowed\s*(?:\+|and|&)\s*reverb|bass\s*boosted|title\s*track|theme\s*song|item\s*song|bhojpuri\s*song|hindi\s*song|bangla\s*song|punjabi\s*song|english\s*song|new\s*song|latest\s*song|hit\s*song|sad\s*song|romantic\s*song|love\s*song|music\s*only|bgm\s*only|only\s*music|no\s*dialogue)\b|(?:মিউজিক\s*ভিডিও|গানের\s*ভিডিও|অফিশিয়াল\s*গান|ফুল\s*গান|অডিও\s*গান|লিরিক্যাল|রিমিক্স\s*গান|ডিজে\s*গান|নতুন\s*গান|ফিউশন\s*গান|नया\s*गाना|फुल\s*सॉन्ग|वीडियो\s*सॉन्ग|ऑफिशियल\s*सॉन्ग|लिरिकल|रीमिक्स\s*सॉन्ग)/i;
  if (strongMusicTitleRe.test(title) && !/\b(natok|drama|episode|vlog|podcast|interview|review)\b/i.test(title)) {
    return true;
  }

  if (/[♪♫♬🎵🎶]/.test(title) && !spokenShowSignal) {
    return true;
  }

  if (!spokenShowSignal) {
    const labelChannel = /(?:\s-\s*topic$|vevo\b|t-series\b|zee\s*music|saregama|sony\s*music|tips\s*official|yrf\b|coke\s*studio|eagle\s*music|g\s*series|cd\s*choice|sangeeta\s*music|svf\s*music)/i.test(creator);
    const hasSongWord = /\b(song|songs|music|remix|lofi|lo-fi|ft\.|feat\.|singer|album|melody|গান|সঙ্গীত|সংগীত|गाना|सॉन्ग)\b/i.test(full);
    if (labelChannel && hasSongWord) return true;
  }

  return false;
}

function isTranslatedForTarget(text: string, targetLang: 'bn' | 'hi'): boolean {
  const clean = sanitizeDubSpeechTextClient(text);
  if (!clean) return false;
  if (!/\p{L}/u.test(clean)) return true;
  const bnCount = (clean.match(/[\u0980-\u09FF]/g) || []).length;
  const hiCount = (clean.match(/[\u0900-\u0963\u0966-\u097F]/g) || []).length;
  const latinCount = (clean.match(/[A-Za-zÀ-ÿ]/g) || []).length;
  if (targetLang === 'bn') return bnCount >= 1 && bnCount >= latinCount && hiCount <= 2;
  return hiCount >= 1 && hiCount >= latinCount && bnCount <= 2;
}

export function detectVideoSourceLanguageHint(opts: {
  title?: string;
  description?: string;
  creatorName?: string;
}): DetectedVideoSourceLang {
  // Never infer native bn/hi from English keywords or noisy descriptions; rely on actual Unicode script in title.
  const titleStr = String(opts.title || '').trim();
  if (!titleStr) return 'other';
  const totalLetters = (titleStr.match(/\p{L}/gu) || []).length;
  const bnChars = (titleStr.match(/[\u0980-\u09FF]/g) || []).length;
  const hiChars = (titleStr.match(/[\u0900-\u0963\u0966-\u097F]/g) || []).length;
  if (bnChars >= 3 && bnChars >= hiChars && bnChars / Math.max(1, totalLetters) >= 0.45) {
    return 'bn';
  }
  if (hiChars >= 3 && hiChars > bnChars && hiChars / Math.max(1, totalLetters) >= 0.45) {
    return 'hi';
  }
  return 'other';
}

export function detectSpeakerGenderHint(opts: {
  title?: string;
  description?: string;
  creatorName?: string;
}): VideoVoiceGender {
  const creatorOnly = String(opts.creatorName || '').toLowerCase();
  const titleOnly = String(opts.title || '');
  const combined = `${titleOnly} ${opts.creatorName || ''} ${(opts.description || '').slice(0, 600)}`;
  const lower = combined.toLowerCase();

  let maleScore = 0;
  let femaleScore = 0;

  if (/\[(woman|female|girl|little girl)[^\]]*\]|\(woman|\bspeaker:\s*(woman|female)\b/i.test(lower)) femaleScore += 10;
  if (/\[(man|male|boy|little boy)[^\]]*\]|\(man|\bspeaker:\s*(man|male)\b/i.test(lower)) maleScore += 10;

  const hiFemMatches = (combined.match(/(?:रही\s*(?:हूँ|हूं|थी|है)|गई\s*(?:थी|हूँ|हूं)?|गयी\s*(?:थी|हूँ|हूं)?|बोली|करती\s*(?:हूँ|हूं|थी)|जाती\s*(?:हूँ|हूं|थी)|मेरे\s+पति|मेरी\s+बहन|लड़की\s+(?:हूँ|हूं))/g) || []).length;
  const hiMaleMatches = (combined.match(/(?:रहा\s*(?:हूँ|हूं|था|है)|गया\s*(?:था|हूँ|हूं)?|बोला\s*(?:था)?|करता\s*(?:हूँ|हूं|था)|मेरी\s+बीवी|लड़का\s+(?:हूँ|हूं))/g) || []).length;
  femaleScore += hiFemMatches * 3;
  maleScore += hiMaleMatches * 3;

  const femWordsRe = /\b(?:apu|didi|boudi|bhabhi|mrs|miss|sister|sis|mom|mummy|mommy|mother|actress|queen|girl|girls|girly|woman|women|lady|ladies|bride|bridal|makeup|skincare|lipstick|mehendi|mehndi|saree|lehenga|kurti|hijab|abaya|beauty|princess|diva|wifey|bestie|kitchen with|rasoi|ranna|rannaghor|grwm)\b/gi;
  const maleWordsRe = /\b(?:bhai|dada|sir|mr|brother|father|dad|actor|king|boy|boys|man|men|gentleman|bro|dude|guy|guys|uncle|prince|prank|mrbeast|lamborghini|supercar|bodybuilder)\b/gi;
  const bnFemRe = /(?<![\u0980-\u09FF])(?:আপু|দিদি|মেয়ে|মেয়ে|বোন|মা|ম্যাডাম|অভিনেত্রী|বউ|ভাবী|বৌদি|স্বামী|বর|শাড়ি|শাড়ি|সাজ|সাজগোজ|রান্নাঘর|লিপস্টিক|মেহেন্দি)(?![\u0980-\u09FF])/g;
  const bnMaleRe = /(?<![\u0980-\u09FF])(?:ভাই|দাদা|স্যার|ছেলে|অভিনেতা|মামা|চাচা|বউকে|স্ত্রী)(?![\u0980-\u09FF])/g;

  femaleScore += (lower.match(femWordsRe) || []).length * 2.2;
  maleScore += (lower.match(maleWordsRe) || []).length * 2;
  femaleScore += (combined.match(bnFemRe) || []).length * 2.4;
  maleScore += (combined.match(bnMaleRe) || []).length * 2;

  const femNames = /\b(nusrat|tanjin|mehazabien|tasnim|sadia|ayesha|fatema|faria|sabina|mithila|porimoni|bidya|puja|pooja|srabanti|subhashree|mimi|koel|alia|deepika|priyanka|katrina|kareena|anushka|shraddha|ananya|sara|janhvi|kriti|shreya|neha|sunidhi|riya|priya|nisha|tanvi|aditi|radhika|sneha|divya|anjali|megha|kiran|swati|pallavi|rashmi|aishwarya|jannat|tisha|moushumi|purnima|keya|sumaiya|mahira|hania|iqra|zara|nadia|farhana|samira|sharmin|nasrin|tania|sonia|kiara|palak|shilpa|madhuri|kajol|rani|vidya|kangana|taapsee|rashmika|samantha|tamanna|mouni|shehnaaz|taylor|selena|ariana|billie|emma|sophia|olivia|sarah|jessica|emily|rachel|maria|lisa|jennie|jisoo|sabrina|dua|zendaya|jennifer|charlotte|amelia|isabella|mia|harper|evelyn|abigail|ella|chloe|grace|lily|hannah|natalie|zoey|ava|bella|maya|naomi|elena|claire|lucy|anna|alice|julia|kate|laura|megan|ashley|nicole|kylie|kendall|hailey|gigi|adele|shakira|rihanna|beyonce|katy|diana|nastya)\b/i;
  const maleNames = /\b(sakib|shakib|tamim|arafat|rafi|tanvir|farhan|tahsan|afran|nisho|mosharraf|chancal|salman|shahrukh|amir|aamir|hrithik|ranbir|ranveer|akshay|ajay|virat|rohit|dhoni|arijit|atif|sonu|jubin|dhruv|carryminati|ashish|bhuvan|harsh|mrbeast|pewdiepie|markiplier|linus|mkbhd|john|david|alex|michael|james|robert|daniel|chris|whistlindiesel|rahul|aman|arjun|varun|kartik|vicky|sidharth|ayushmann|rajkummar|pankaj|nawaz|manoj|kapil|elvish|fukra|triggered|techno|vlad|niki)\b/i;

  if (creatorOnly) {
    if (femNames.test(creatorOnly)) femaleScore += 7;
    if (maleNames.test(creatorOnly)) maleScore += 7;
    if (/\b(girl|queen|princess|mom|sis|miss|lady|makeup|beauty)\b/i.test(creatorOnly)) femaleScore += 4;
    if (/\b(boy|king|prince|dad|bro|mr|sir)\b/i.test(creatorOnly)) maleScore += 4;
  }

  if (femNames.test(lower)) femaleScore += 5;
  if (maleNames.test(lower)) maleScore += 5;

  return femaleScore > maleScore ? 'female' : 'male';
}

export function getVideoDetectedSourceLang(
  dubKey?: string | null,
  hint?: { title?: string; description?: string; creatorName?: string }
): DetectedVideoSourceLang {
  const cleanKey = String(dubKey || '').trim();
  if (cleanKey && detectedSourceLangMap.has(cleanKey)) {
    return detectedSourceLangMap.get(cleanKey)!;
  }
  if (hint) {
    return detectVideoSourceLanguageHint(hint);
  }
  return 'other';
}

export function setVideoDetectedSourceLang(
  dubKey: string,
  lang: DetectedVideoSourceLang
): void {
  const cleanKey = String(dubKey || '').trim();
  if (!cleanKey) return;
  if (detectedSourceLangMap.get(cleanKey) === lang) return;
  detectedSourceLangMap.set(cleanKey, lang);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(SOURCE_LANG_CHANGE_EVENT, { detail: { dubKey: cleanKey, lang } })
    );
  }
}

export function useVideoDetectedSourceLang(
  dubKey?: string | null,
  hint?: { title?: string; description?: string; creatorName?: string }
): DetectedVideoSourceLang {
  const cleanKey = String(dubKey || '').trim();
  const [sourceLang, setSourceLang] = useState<DetectedVideoSourceLang>(() =>
    getVideoDetectedSourceLang(cleanKey, hint)
  );

  useEffect(() => {
    setSourceLang(getVideoDetectedSourceLang(cleanKey, hint));
  }, [cleanKey, hint?.title, hint?.description, hint?.creatorName]);

  useEffect(() => {
    if (!cleanKey) return;
    const onEvt = (evt: Event) => {
      const detail = (evt as CustomEvent<{ dubKey: string; lang: DetectedVideoSourceLang }>).detail;
      if (detail?.dubKey === cleanKey) {
        setSourceLang(detail.lang);
      }
    };
    window.addEventListener(SOURCE_LANG_CHANGE_EVENT, onEvt);
    return () => window.removeEventListener(SOURCE_LANG_CHANGE_EVENT, onEvt);
  }, [cleanKey]);

  return sourceLang;
}

export function getAllowedVoiceLanguagesForSource(
  _sourceLang?: DetectedVideoSourceLang
): VideoVoiceLanguage[] {
  return ['bn', 'hi', 'original'];
}

export function resolveVoiceLanguageForSource(
  desired: VideoVoiceLanguage | undefined,
  _sourceLang?: DetectedVideoSourceLang
): VideoVoiceLanguage {
  if (desired === 'hi' || desired === 'original' || desired === 'bn') {
    return desired;
  }
  return 'original';
}

export function getVideoVoiceLanguage(
  dubKey?: string | null,
  sourceLang: DetectedVideoSourceLang = 'other'
): VideoVoiceLanguage {
  const cleanKey = String(dubKey || '').trim();
  if (!cleanKey) return resolveVoiceLanguageForSource(undefined, sourceLang);
  const map = readStorageMap<VideoVoiceLanguage>(LANG_STORAGE_KEY);
  return resolveVoiceLanguageForSource(map[cleanKey], sourceLang);
}

export function setVideoVoiceLanguage(dubKey: string, lang: VideoVoiceLanguage): void {
  const cleanKey = String(dubKey || '').trim();
  if (!cleanKey) return;
  const map = readStorageMap<VideoVoiceLanguage>(LANG_STORAGE_KEY);
  map[cleanKey] = lang;
  writeStorageMap(LANG_STORAGE_KEY, map);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(LANGUAGE_CHANGE_EVENT, { detail: { dubKey: cleanKey, lang } })
    );
  }
}

export function useVideoVoiceLanguage(
  dubKey?: string | null,
  sourceLang: DetectedVideoSourceLang = 'other'
): [VideoVoiceLanguage, (lang: VideoVoiceLanguage) => void] {
  const cleanKey = String(dubKey || '').trim();
  const [language, setLangState] = useState<VideoVoiceLanguage>(() =>
    getVideoVoiceLanguage(cleanKey, sourceLang)
  );

  useEffect(() => {
    setLangState(getVideoVoiceLanguage(cleanKey, sourceLang));
  }, [cleanKey, sourceLang]);

  useEffect(() => {
    if (!cleanKey) return;
    const onCustom = (evt: Event) => {
      const detail = (evt as CustomEvent<{ dubKey: string; lang: VideoVoiceLanguage }>).detail;
      if (detail?.dubKey === cleanKey) {
        setLangState(resolveVoiceLanguageForSource(detail.lang, sourceLang));
      }
    };
    const onStorage = (evt: StorageEvent) => {
      if (evt.key === LANG_STORAGE_KEY) {
        setLangState(getVideoVoiceLanguage(cleanKey, sourceLang));
      }
    };
    window.addEventListener(LANGUAGE_CHANGE_EVENT, onCustom);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(LANGUAGE_CHANGE_EVENT, onCustom);
      window.removeEventListener('storage', onStorage);
    };
  }, [cleanKey, sourceLang]);

  const updateLanguage = useCallback(
    (nextLang: VideoVoiceLanguage) => {
      const resolved = resolveVoiceLanguageForSource(nextLang, sourceLang);
      setLangState(resolved);
      if (cleanKey) {
        setVideoVoiceLanguage(cleanKey, resolved);
      }
    },
    [cleanKey, sourceLang]
  );

  return [language, updateLanguage];
}

export function getVideoVoiceGender(
  dubKey?: string | null,
  hint?: { title?: string; description?: string; creatorName?: string }
): VideoVoiceGender {
  const cleanKey = String(dubKey || '').trim();
  if (cleanKey) {
    const manual = readStorageMap<VideoVoiceGender>(GENDER_STORAGE_KEY)[cleanKey];
    if (manual === 'male' || manual === 'female') return manual;
    if (detectedGenderMap.has(cleanKey)) return detectedGenderMap.get(cleanKey)!;
  }
  return hint ? detectSpeakerGenderHint(hint) : 'male';
}

export function setVideoVoiceGender(dubKey: string, gender: VideoVoiceGender): void {
  const cleanKey = String(dubKey || '').trim();
  if (!cleanKey) return;
  const map = readStorageMap<VideoVoiceGender>(GENDER_STORAGE_KEY);
  map[cleanKey] = gender;
  writeStorageMap(GENDER_STORAGE_KEY, map);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(GENDER_CHANGE_EVENT, { detail: { dubKey: cleanKey, gender } })
    );
  }
}

export function setDetectedVideoVoiceGender(dubKey: string, gender: VideoVoiceGender): void {
  const cleanKey = String(dubKey || '').trim();
  if (!cleanKey) return;
  detectedGenderMap.set(cleanKey, gender);
  const manual = readStorageMap<VideoVoiceGender>(GENDER_STORAGE_KEY)[cleanKey];
  if (!manual && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(GENDER_CHANGE_EVENT, { detail: { dubKey: cleanKey, gender } })
    );
  }
}

export function useVideoVoiceGender(
  dubKey?: string | null,
  hint?: { title?: string; description?: string; creatorName?: string }
): [VideoVoiceGender, (g: VideoVoiceGender) => void] {
  const cleanKey = String(dubKey || '').trim();
  const [gender, setGenderState] = useState<VideoVoiceGender>(() =>
    getVideoVoiceGender(cleanKey, hint)
  );

  useEffect(() => {
    setGenderState(getVideoVoiceGender(cleanKey, hint));
  }, [cleanKey, hint?.title, hint?.description, hint?.creatorName]);

  useEffect(() => {
    if (!cleanKey) return;
    const onEvt = (evt: Event) => {
      const detail = (evt as CustomEvent<{ dubKey: string; gender: VideoVoiceGender }>).detail;
      if (detail?.dubKey === cleanKey) {
        setGenderState(getVideoVoiceGender(cleanKey, hint));
      }
    };
    const onStorage = (evt: StorageEvent) => {
      if (evt.key === GENDER_STORAGE_KEY) {
        setGenderState(getVideoVoiceGender(cleanKey, hint));
      }
    };
    window.addEventListener(GENDER_CHANGE_EVENT, onEvt);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(GENDER_CHANGE_EVENT, onEvt);
      window.removeEventListener('storage', onStorage);
    };
  }, [cleanKey, hint?.title, hint?.description, hint?.creatorName]);

  const updateGender = useCallback(
    (next: VideoVoiceGender) => {
      setGenderState(next);
      if (cleanKey) setVideoVoiceGender(cleanKey, next);
    },
    [cleanKey]
  );

  return [gender, updateGender];
}

export function getVideoVoiceLabel(lang: VideoVoiceLanguage): string {
  if (lang === 'hi') return 'हिन्दी';
  if (lang === 'original') return 'Original';
  return 'বাংলা';
}

// ==========================================
// WEB AUDIO API STUDIO MULTI-BAND MID-SIDE VOCAL CANCELER + 100% CONSTANT BGM PRESERVER
// Works on BOTH Native <video> AND CORS-separated YouTube <audio> tracks!
// ==========================================
interface NativeVocalCancelerGraph {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
  bypassGain: GainNode;
  remixGain: GainNode;
  sideSum: GainNode;
  sideOut: GainNode;
  centerSpeechGain: GainNode;
  bassGain: GainNode;
  airGain: GainNode;
  sideAnalyser: AnalyserNode;
  monoAnalyser: AnalyserNode;
  preAnalyser: AnalyserNode;
  timeBuf: Float32Array<ArrayBuffer>;
  sideBuf: Float32Array<ArrayBuffer>;
  monoBuf: Float32Array<ArrayBuffer>;
  profileHistory: Array<Omit<LiveAcousticProfile, 'speakerId'>>;
  recentF0s: number[];
  f0Clusters: number[];
  pendingClusterIdx: number;
  pendingClusterCount: number;
  lastProfile?: LiveAcousticProfile;
  lastRawF0: number;
  lastF0SwitchMs: number;
  liveSpeakerId: number;
  isMonoTrack: boolean;
  isSpeaking: boolean;
  vocalRemovalActive: boolean;
}

const nativeVocalCancelerMap = new WeakMap<HTMLMediaElement, NativeVocalCancelerGraph>();

export function canUseNativeVocalCanceler(mediaEl?: HTMLMediaElement | null): boolean {
  if (typeof window === 'undefined' || !mediaEl) return false;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;
  const src = String(mediaEl.currentSrc || mediaEl.getAttribute('src') || mediaEl.src || '').trim();
  if (!src) return false;
  if (src.startsWith('blob:') || src.startsWith('data:') || src.startsWith('/')) return true;
  try {
    const parsed = new URL(src, window.location.href);
    if (parsed.origin === window.location.origin) return true;
    const crossOrigin = mediaEl.getAttribute('crossorigin');
    return Boolean(crossOrigin === 'anonymous' || crossOrigin === 'use-credentials');
  } catch {
    return false;
  }
}

function getOrAttachNativeVocalCanceler(mediaEl: HTMLMediaElement): NativeVocalCancelerGraph | null {
  const existing = nativeVocalCancelerMap.get(mediaEl);
  if (existing) return existing;
  if (!canUseNativeVocalCanceler(mediaEl)) return null;

  try {
    const ctx = getOrCreateDubPlaybackContext();
    if (!ctx) return null;
    const source = ctx.createMediaElementSource(mediaEl);

    const preAnalyser = ctx.createAnalyser();
    preAnalyser.fftSize = 2048;

    const bypassGain = ctx.createGain();
    bypassGain.gain.value = 1;
    source.connect(bypassGain);
    bypassGain.connect(ctx.destination);

    // Mode 2: Studio Mid-Side Spectral Vocal Canceler (cancels center spoken words, keeps BGM & SFX alive!)
    const remixGain = ctx.createGain();
    remixGain.gain.value = 0;
    remixGain.connect(ctx.destination);

    const splitter = ctx.createChannelSplitter(2);
    source.connect(splitter);

    // 2A: Stereo side signal (L - R) -> boosted gently during dubbing to keep music, lyrics, memes, and SFX crisp
    const sideSum = ctx.createGain();
    const leftPos = ctx.createGain();
    const rightNeg = ctx.createGain();
    leftPos.gain.value = 1;
    rightNeg.gain.value = -1;
    splitter.connect(leftPos, 0);
    splitter.connect(rightNeg, 1);
    leftPos.connect(sideSum);
    rightNeg.connect(sideSum);

    const sideHP = ctx.createBiquadFilter();
    sideHP.type = 'highpass';
    sideHP.frequency.value = 95;
    sideSum.connect(sideHP);

    const sideOut = ctx.createGain();
    sideOut.gain.value = 1.25;
    sideHP.connect(sideOut);
    sideOut.connect(remixGain);

    const sideAnalyser = ctx.createAnalyser();
    sideAnalyser.fftSize = 512;
    sideSum.connect(sideAnalyser);

    // 2B: Center Sum (0.5 * L + 0.5 * R):
    // Track speaker pitch F0 cleanly from centered voice (90-330Hz) while surgically canceling dialogue formants!
    const monoSum = ctx.createGain();
    monoSum.gain.value = 0.5;
    splitter.connect(monoSum, 0);
    splitter.connect(monoSum, 1);

    const pitchHP = ctx.createBiquadFilter();
    pitchHP.type = 'highpass';
    pitchHP.frequency.value = 90;
    pitchHP.Q.value = 0.7;
    const pitchLP = ctx.createBiquadFilter();
    pitchLP.type = 'lowpass';
    pitchLP.frequency.value = 330;
    pitchLP.Q.value = 0.7;
    monoSum.connect(pitchHP);
    pitchHP.connect(pitchLP);
    pitchLP.connect(preAnalyser);

    const bassLP = ctx.createBiquadFilter();
    bassLP.type = 'lowpass';
    bassLP.frequency.value = 115;
    bassLP.Q.value = 0.85;
    const bassGain = ctx.createGain();
    bassGain.gain.value = 1.08;
    monoSum.connect(bassLP);
    bassLP.connect(bassGain);
    bassGain.connect(remixGain);

    const airHP = ctx.createBiquadFilter();
    airHP.type = 'highpass';
    airHP.frequency.value = 6400;
    airHP.Q.value = 0.75;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.95;
    monoSum.connect(airHP);
    airHP.connect(airGain);
    airGain.connect(remixGain);

    const notchFreqs = [210, 420, 780, 1300, 2100, 3200, 4600];
    let prevNode: AudioNode = monoSum;
    for (const freq of notchFreqs) {
      const notch = ctx.createBiquadFilter();
      notch.type = 'peaking';
      notch.frequency.value = freq;
      notch.Q.value = 1.4;
      notch.gain.value = -36;
      prevNode.connect(notch);
      prevNode = notch;
    }

    const centerSpeechGain = ctx.createGain();
    centerSpeechGain.gain.value = 1.0;
    prevNode.connect(centerSpeechGain);
    centerSpeechGain.connect(remixGain);

    const monoAnalyser = ctx.createAnalyser();
    monoAnalyser.fftSize = 512;
    monoSum.connect(monoAnalyser);

    const graph: NativeVocalCancelerGraph = {
      ctx,
      source,
      bypassGain,
      remixGain,
      sideSum,
      sideOut,
      centerSpeechGain,
      bassGain,
      airGain,
      sideAnalyser,
      monoAnalyser,
      preAnalyser,
      timeBuf: new Float32Array(new ArrayBuffer(preAnalyser.fftSize * 4)),
      sideBuf: new Float32Array(new ArrayBuffer(sideAnalyser.fftSize * 4)),
      monoBuf: new Float32Array(new ArrayBuffer(monoAnalyser.fftSize * 4)),
      profileHistory: [],
      recentF0s: [],
      f0Clusters: [],
      pendingClusterIdx: -1,
      pendingClusterCount: 0,
      lastRawF0: 0,
      lastF0SwitchMs: 0,
      liveSpeakerId: 0,
      isMonoTrack: false,
      isSpeaking: false,
      vocalRemovalActive: false,
    };

    nativeVocalCancelerMap.set(mediaEl, graph);
    return graph;
  } catch {
    return null;
  }
}

function updateNativeMixLevels(graph: NativeVocalCancelerGraph): void {
  const now = graph.ctx.currentTime;
  // Eliminate center spoken dialogue completely (0) while keeping stereo BGM, sub-bass (<115Hz), and air (>6.4kHz) alive!
  const targetCenter = graph.isSpeaking ? 0 : 1.0;
  const targetBass = graph.isSpeaking ? (graph.isMonoTrack ? 0.08 : 0.45) : 1.08;
  const targetAir = graph.isSpeaking ? (graph.isMonoTrack ? 0.06 : 0.25) : 0.95;
  const targetSide = graph.isSpeaking ? 1.5 : 1.15;
  graph.centerSpeechGain.gain.setTargetAtTime(targetCenter, now, 0.025);
  graph.bassGain.gain.setTargetAtTime(targetBass, now, 0.025);
  graph.airGain.gain.setTargetAtTime(targetAir, now, 0.025);
  graph.sideOut.gain.setTargetAtTime(targetSide, now, 0.03);
}

function setNativeVocalSpeaking(mediaEl: HTMLMediaElement | null | undefined, speaking: boolean): void {
  if (!mediaEl) return;
  const graph = nativeVocalCancelerMap.get(mediaEl);
  if (!graph || !graph.vocalRemovalActive) return;
  if (graph.isSpeaking === speaking) return;
  graph.isSpeaking = speaking;
  updateNativeMixLevels(graph);
}

function setNativeVocalCancelerMode(
  mediaEl: HTMLMediaElement | null | undefined,
  enableVocalRemoval: boolean,
  isUserMuted: boolean
): boolean {
  if (!mediaEl) return false;
  const existingGraph = nativeVocalCancelerMap.get(mediaEl);
  if (!enableVocalRemoval) {
    if (!existingGraph) return false;
    existingGraph.vocalRemovalActive = false;
    existingGraph.isSpeaking = false;
    const now = existingGraph.ctx.currentTime;
    existingGraph.bypassGain.gain.setTargetAtTime(isUserMuted ? 0 : 1, now, 0.03);
    existingGraph.remixGain.gain.setTargetAtTime(0, now, 0.03);
    updateNativeMixLevels(existingGraph);
    return true;
  }
  if (!existingGraph) {
    const ctx = getOrCreateDubPlaybackContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
      // Never hijack native <video> audio into a suspended AudioContext
      if (ctx.state === 'suspended') return false;
    }
  }
  const graph = existingGraph || getOrAttachNativeVocalCanceler(mediaEl);
  if (!graph) return false;

  graph.vocalRemovalActive = enableVocalRemoval;
  if (!enableVocalRemoval) graph.isSpeaking = false;
  if (graph.ctx.state === 'suspended' && !isUserMuted) {
    void graph.ctx.resume().catch(() => {});
  }
  const now = graph.ctx.currentTime;
  const targetBypass = isUserMuted || enableVocalRemoval ? 0 : 1;
  const targetRemix = isUserMuted || !enableVocalRemoval ? 0 : 1.0;
  graph.bypassGain.gain.setTargetAtTime(targetBypass, now, 0.03);
  graph.remixGain.gain.setTargetAtTime(targetRemix, now, 0.03);
  updateNativeMixLevels(graph);
  return true;
}

function sampleNativeAcousticState(mediaEl: HTMLMediaElement | null | undefined): LiveAcousticProfile | null {
  if (!mediaEl) return null;
  const graph = nativeVocalCancelerMap.get(mediaEl);
  if (!graph || graph.ctx.state !== 'running') return null;

  graph.sideAnalyser.getFloatTimeDomainData(graph.sideBuf);
  graph.monoAnalyser.getFloatTimeDomainData(graph.monoBuf);
  let sideSq = 0;
  let monoSq = 0;
  for (let i = 0; i < graph.sideBuf.length; i++) {
    sideSq += graph.sideBuf[i] * graph.sideBuf[i];
    monoSq += graph.monoBuf[i] * graph.monoBuf[i];
  }
  const sideRms = Math.sqrt(sideSq / graph.sideBuf.length);
  const monoRms = Math.sqrt(monoSq / graph.monoBuf.length);
  const isMonoNow = graph.vocalRemovalActive && monoRms > 0.015 && sideRms < 0.004;
  if (isMonoNow !== graph.isMonoTrack) {
    graph.isMonoTrack = isMonoNow;
    updateNativeMixLevels(graph);
  }

  graph.preAnalyser.getFloatTimeDomainData(graph.timeBuf);
  const buf = graph.timeBuf;
  const n = buf.length;
  let rms = 0;
  for (let i = 0; i < n; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / n);
  if (rms < 0.015) return graph.lastProfile || null;

  const sampleRate = graph.ctx.sampleRate || 48000;
  const minLag = Math.max(20, Math.floor(sampleRate / 340));
  const maxLag = Math.min(Math.floor(sampleRate / 78), Math.floor(n / 2) - 1);
  if (maxLag <= minLag + 4) return graph.lastProfile || null;

  // YIN Cumulative Mean Normalized Difference Function (CMNDF) — eliminates octave-halving/doubling errors!
  const diff = new Float32Array(maxLag + 1);
  for (let tau = minLag; tau <= maxLag; tau++) {
    let sum = 0;
    const limit = n - tau;
    for (let i = 0; i < limit; i += 2) {
      const d = buf[i] - buf[i + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }

  const cmndf = new Float32Array(maxLag + 1);
  cmndf[0] = 1;
  let runningSum = 0;
  let runningCount = 0;
  let bestLag = -1;
  let bestMin = 1.0;
  for (let tau = minLag; tau <= maxLag; tau++) {
    runningSum += diff[tau];
    runningCount += 1;
    const norm = runningSum > 1e-8 ? diff[tau] / (runningSum / runningCount) : 1.0;
    cmndf[tau] = norm;
    if (norm < bestMin) {
      bestMin = norm;
      bestLag = tau;
    }
  }

  // Pick first clear YIN dip < 0.24 so fundamental pitch beats sub-harmonic octaves (e.g. 2*T0)
  let yinLag = bestLag;
  for (let tau = minLag + 1; tau < maxLag; tau++) {
    if (cmndf[tau] < 0.24 && cmndf[tau] <= cmndf[tau - 1] && cmndf[tau] <= cmndf[tau + 1]) {
      yinLag = tau;
      bestMin = cmndf[tau];
      break;
    }
  }

  if (yinLag > 0 && bestMin <= 0.24) {
    const rawF0 = sampleRate / yinLag;
    graph.recentF0s.push(rawF0);
    if (graph.recentF0s.length > 5) graph.recentF0s.shift();
    const sorted = [...graph.recentF0s].sort((a, b) => a - b);
    const f0 = sorted[Math.floor(sorted.length / 2)] || rawF0;

    // Wide cluster tolerance (42Hz) + 500ms / 3-frame hysteresis so 1 solo speaker never splits into multiple voices!
    let matchedIdx = -1;
    let closestDist = 999;
    for (let c = 0; c < graph.f0Clusters.length; c++) {
      const d = Math.abs(f0 - graph.f0Clusters[c]);
      if (d < 42 && d < closestDist) {
        closestDist = d;
        matchedIdx = c;
      }
    }
    const nowMs = performance.now();
    if (matchedIdx !== -1) {
      graph.f0Clusters[matchedIdx] = graph.f0Clusters[matchedIdx] * 0.84 + f0 * 0.16;
      if (matchedIdx !== graph.liveSpeakerId) {
        if (graph.pendingClusterIdx === matchedIdx) {
          graph.pendingClusterCount += 1;
        } else {
          graph.pendingClusterIdx = matchedIdx;
          graph.pendingClusterCount = 1;
        }
        if (graph.pendingClusterCount >= 3 && nowMs - graph.lastF0SwitchMs >= 500) {
          graph.liveSpeakerId = matchedIdx;
          graph.lastF0SwitchMs = nowMs;
          graph.pendingClusterIdx = -1;
          graph.pendingClusterCount = 0;
        }
      } else {
        graph.pendingClusterIdx = -1;
        graph.pendingClusterCount = 0;
      }
    } else if (graph.f0Clusters.length === 0) {
      graph.f0Clusters.push(f0);
      graph.liveSpeakerId = 0;
      graph.lastF0SwitchMs = nowMs;
    } else if (graph.f0Clusters.length < 4) {
      if (graph.pendingClusterIdx === 99) {
        graph.pendingClusterCount += 1;
      } else {
        graph.pendingClusterIdx = 99;
        graph.pendingClusterCount = 1;
      }
      if (graph.pendingClusterCount >= 3 && nowMs - graph.lastF0SwitchMs >= 500) {
        graph.f0Clusters.push(f0);
        graph.liveSpeakerId = graph.f0Clusters.length - 1;
        graph.lastF0SwitchMs = nowMs;
        graph.pendingClusterIdx = -1;
        graph.pendingClusterCount = 0;
      }
    }
    graph.lastRawF0 = f0;

    // Accurately separate female (>=165Hz) vs male (<=146Hz) voices with symmetric voting
    let sample: Omit<LiveAcousticProfile, 'speakerId'> | null = null;
    if (f0 >= 265) {
      sample = { gender: 'female', ageGroup: 'child', voiceTone: 'light' };
    } else if (f0 >= 165) {
      sample = {
        gender: 'female',
        ageGroup: 'adult',
        voiceTone: f0 > 202 ? 'light' : 'medium',
      };
    } else if (f0 <= 146) {
      sample = {
        gender: 'male',
        ageGroup: 'adult',
        voiceTone: f0 < 115 ? 'deep' : f0 > 134 ? 'light' : 'medium',
      };
    }

    if (sample) {
      graph.profileHistory.push(sample);
      if (graph.profileHistory.length > 5) graph.profileHistory.shift();

      if (graph.profileHistory.length >= 2) {
        const femVotes = graph.profileHistory.filter((p) => p.gender === 'female').length;
        const maleVotes = graph.profileHistory.filter((p) => p.gender === 'male').length;
        const childVotes = graph.profileHistory.filter((p) => p.ageGroup === 'child').length;
        const deepVotes = graph.profileHistory.filter((p) => p.voiceTone === 'deep').length;
        const lightVotes = graph.profileHistory.filter((p) => p.voiceTone === 'light').length;

        graph.lastProfile = {
          gender: femVotes > maleVotes || (femVotes === maleVotes && f0 >= 165) ? 'female' : 'male',
          ageGroup: childVotes >= 3 && f0 >= 265 ? 'child' : 'adult',
          voiceTone: deepVotes >= 3 ? 'deep' : lightVotes >= 3 ? 'light' : 'medium',
          speakerId: graph.liveSpeakerId,
        };
      }
    }
  }

  return graph.lastProfile || null;
}

// ==========================================
// PURE SILKY NEURAL AUDIO PLAYBACK & EMOTION/BREATH ENGINE
// ==========================================
function getOrCreateSharedAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioEl) {
    sharedAudioEl = new Audio();
    sharedAudioEl.preload = 'auto';
  }
  return sharedAudioEl;
}

function stopAllDubbingPlayback(): void {
  activeUtteranceToken += 1;
  if (activeBufferSource) {
    try {
      activeBufferSource.onended = null;
      activeBufferSource.stop();
      activeBufferSource.disconnect();
    } catch {
      // ignore
    }
    activeBufferSource = null;
  }
  if (sharedAudioEl) {
    try {
      sharedAudioEl.pause();
      sharedAudioEl.currentTime = 0;
      sharedAudioEl.onended = null;
      sharedAudioEl.onerror = null;
    } catch {
      // ignore
    }
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

export function stopDubbingForOwner(ownerId: string): void {
  if (activeOwnerId === ownerId) {
    activeOwnerId = null;
    stopAllDubbingPlayback();
  }
}

function cacheTtsBlobUrl(cacheKey: string, url: string, rawBuf?: ArrayBuffer): void {
  if (ttsBlobUrlCache.size >= 300) {
    const firstKey = ttsBlobUrlCache.keys().next().value;
    if (firstKey) {
      const oldUrl = ttsBlobUrlCache.get(firstKey);
      ttsBlobUrlCache.delete(firstKey);
      ttsArrayBufferCache.delete(firstKey);
      ttsDurationCache.delete(firstKey);
      if (oldUrl) {
        try {
          URL.revokeObjectURL(oldUrl);
        } catch {
          // ignore
        }
      }
    }
  }
  ttsBlobUrlCache.set(cacheKey, url);
  if (rawBuf) {
    ttsArrayBufferCache.set(cacheKey, rawBuf);
  }
}

function measureBlobDuration(blobUrl: string, cacheKey: string): Promise<number | null> {
  const existing = ttsDurationCache.get(cacheKey);
  if (typeof existing === 'number' && existing > 0) return Promise.resolve(existing);

  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve(null);
      return;
    }
    const probe = new Audio();
    probe.preload = 'metadata';
    const done = (dur: number | null) => {
      probe.onloadedmetadata = null;
      probe.onerror = null;
      probe.src = '';
      if (dur && Number.isFinite(dur) && dur > 0.1) {
        ttsDurationCache.set(cacheKey, dur);
        resolve(dur);
      } else {
        resolve(null);
      }
    };
    probe.onloadedmetadata = () => done(probe.duration);
    probe.onerror = () => done(null);
    probe.src = blobUrl;
    window.setTimeout(() => done(null), 900);
  });
}

async function prefetchTtsAudioUrl(
  text: string,
  lang: 'bn' | 'hi',
  gender: VideoVoiceGender,
  ageGroup: VideoVoiceAgeGroup = 'adult',
  voiceTone: VideoVoiceTone = 'medium',
  speakerId = 0,
  emotion: VideoVoiceEmotion = 'neutral',
  breathBefore = false,
  ratePctHint = 0
): Promise<{ url: string; cacheKey: string; arrayBuffer?: ArrayBuffer; durationSec: number | null } | null> {
  const cleanText = sanitizeDubSpeechTextClient(text).slice(0, 220);
  if (!cleanText) return null;
  const spSlot = Math.max(0, Math.min(99, speakerId)) % 8;
  const cleanRate = Math.max(-10, Math.min(40, Math.round(ratePctHint)));
  const cacheKey = `v12:${lang}:${gender}:${ageGroup}:${voiceTone}:${emotion}:${breathBefore ? 1 : 0}:${cleanRate}:${spSlot}:${cleanText}`;
  const cached = ttsBlobUrlCache.get(cacheKey);
  if (cached) {
    const dur = ttsDurationCache.get(cacheKey) ?? (await measureBlobDuration(cached, cacheKey));
    return { url: cached, cacheKey, arrayBuffer: ttsArrayBufferCache.get(cacheKey), durationSec: dur };
  }

  let task = ttsInflight.get(cacheKey);
  if (!task) {
    if (!isMotherlandServerAvailable()) {
      return null;
    }
    task = (async () => {
      const url = `/api/tts?lang=${encodeURIComponent(lang)}&gender=${encodeURIComponent(gender)}&age=${encodeURIComponent(ageGroup)}&tone=${encodeURIComponent(voiceTone)}&emotion=${encodeURIComponent(emotion)}&breath=${breathBefore ? '1' : '0'}&ratePct=${encodeURIComponent(String(cleanRate))}&speakerId=${encodeURIComponent(String(speakerId))}&q=${encodeURIComponent(cleanText)}`;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
          if (res.ok) {
            const arrBuf = await res.arrayBuffer();
            if (arrBuf && arrBuf.byteLength >= 128) {
              const blob = new Blob([arrBuf], { type: res.headers.get('Content-Type') || 'audio/mpeg' });
              const objUrl = URL.createObjectURL(blob);
              cacheTtsBlobUrl(cacheKey, objUrl, arrBuf);
              void measureBlobDuration(objUrl, cacheKey);
              return objUrl;
            }
          }
        } catch {
          // retry once
        }
        if (attempt === 0) {
          await new Promise((r) => window.setTimeout(r, 250));
        }
      }
      return null;
    })().finally(() => {
      ttsInflight.delete(cacheKey);
    });
    ttsInflight.set(cacheKey, task);
  }

  const resolvedUrl = await task;
  if (!resolvedUrl) return null;
  const dur = ttsDurationCache.get(cacheKey) ?? (await measureBlobDuration(resolvedUrl, cacheKey));
  return { url: resolvedUrl, cacheKey, arrayBuffer: ttsArrayBufferCache.get(cacheKey), durationSec: dur };
}

function speakViaWebSpeech(
  text: string,
  lang: 'bn' | 'hi',
  gender: VideoVoiceGender,
  ageGroup: VideoVoiceAgeGroup,
  voiceTone: VideoVoiceTone,
  rate: number,
  token: number,
  onStart: (() => void) | undefined,
  onDone: () => void
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onDone();
    return false;
  }
  try {
    const voices = window.speechSynthesis.getVoices();
    const targetPrefix = lang === 'hi' ? 'hi' : 'bn';
    const langVoices = voices.filter((v) => v.lang.toLowerCase().startsWith(targetPrefix));
    // CRITICAL: Never fake playback or render silent subtitles when system lacks bn/hi SpeechSynthesis voices!
    if (langVoices.length === 0) {
      onDone();
      return false;
    }

    const utter = new SpeechSynthesisUtterance(text);
    const genderRegex =
      gender === 'male'
        ? /\b(male|man|pradeep|bashkar|madhur|hemant|rishi|david|guy)\b/i
        : /\b(female|woman|nabanita|tanishaa|swara|kalpana|lekha|heera)\b/i;

    const pickedVoice =
      langVoices.find((v) => genderRegex.test(v.name)) ||
      langVoices.find((v) => v.lang.toLowerCase().startsWith(`${targetPrefix}-bd`)) ||
      langVoices[0];

    if (pickedVoice) {
      utter.voice = pickedVoice;
    }
    utter.lang = lang === 'hi' ? 'hi-IN' : 'bn-BD';
    let pitch = gender === 'male' ? 0.86 : 1.06;
    if (ageGroup === 'child') pitch = gender === 'male' ? 1.25 : 1.38;
    else if (ageGroup === 'young') pitch = gender === 'male' ? 0.94 : 1.10;
    else if (ageGroup === 'elder') pitch = gender === 'male' ? 0.78 : 0.98;
    else if (voiceTone === 'deep') pitch = gender === 'male' ? 0.74 : 0.96;
    else if (voiceTone === 'light') pitch = gender === 'male' ? 0.96 : 1.15;
    utter.pitch = pitch;
    utter.rate = Math.min(1.38, Math.max(0.94, rate));
    utter.onstart = () => {
      if (activeUtteranceToken === token) onStart?.();
    };
    utter.onend = () => {
      if (activeUtteranceToken === token) onDone();
    };
    utter.onerror = () => {
      if (activeUtteranceToken === token) onDone();
    };
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    onDone();
    return false;
  }
}

function computeSegmentTiming(
  seg: { startSec: number; endSec: number },
  nextSeg: { startSec: number } | undefined,
  phraseText: string
): { targetWindowSec: number; ratePctHint: number } {
  const segSpan = Math.max(0.50, seg.endSec - seg.startSec);
  const untilNext = nextSeg ? Math.max(0.55, nextSeg.startSec - seg.startSec - 0.02) : segSpan;
  const targetWindowSec = Math.min(Math.max(segSpan * 1.04, 0.58), untilNext);
  const estCharsPerSec = 14.8;
  const desiredRatio = (String(phraseText || '').length / estCharsPerSec) / targetWindowSec;
  // Bucket to nearest 4% so prefetch & playback always share the exact same TTS cache key!
  const rawPct = Math.max(-8, Math.min(40, (desiredRatio - 1) * 100));
  const ratePctHint = Math.round(rawPct / 4) * 4;
  return { targetWindowSec, ratePctHint };
}

async function playDubbedPhrase(opts: {
  ownerId: string;
  text: string;
  lang: 'bn' | 'hi';
  gender: VideoVoiceGender;
  ageGroup: VideoVoiceAgeGroup;
  voiceTone: VideoVoiceTone;
  speakerId: number;
  emotion: VideoVoiceEmotion;
  breathBefore: boolean;
  ratePctHint: number;
  targetWindowSec?: number;
  speakerWordsPerSec?: number;
  segStartSec?: number;
  segEndSec?: number;
  getLiveTime?: () => number;
  onStart?: () => void;
  onFinish?: (didPlay?: boolean) => void;
}): Promise<void> {
  const {
    ownerId,
    text,
    lang,
    gender,
    ageGroup,
    voiceTone,
    speakerId,
    emotion,
    breathBefore,
    ratePctHint,
    targetWindowSec,
    speakerWordsPerSec,
    segStartSec,
    segEndSec,
    getLiveTime,
    onStart,
    onFinish,
  } = opts;
  const cleanText = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleanText) {
    onFinish?.(false);
    return;
  }

  activeOwnerId = ownerId;
  stopAllDubbingPlayback();
  const token = activeUtteranceToken;

  let watchdogTimer: number | null = null;
  const finishOnce = (() => {
    let called = false;
    return (didPlay = false) => {
      if (called) return;
      called = true;
      if (watchdogTimer !== null) {
        window.clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
      onFinish?.(didPlay);
    };
  })();

  const estimatedSec = Math.max(0.75, cleanText.length / 13.8);
  watchdogTimer = window.setTimeout(() => {
    if (activeUtteranceToken === token) {
      finishOnce(false);
    }
  }, Math.max(7000, Math.round(estimatedSec * 1000) + 3200));

  const fetched = await prefetchTtsAudioUrl(
    cleanText,
    lang,
    gender,
    ageGroup,
    voiceTone,
    speakerId,
    emotion,
    breathBefore,
    ratePctHint
  );
  if (activeUtteranceToken !== token || activeOwnerId !== ownerId) {
    finishOnce(false);
    return;
  }
  if (!fetched) {
    // Fallback strictly ONLY if real local system SpeechSynthesis voice exists (never emit silent subtitles!)
    speakViaWebSpeech(cleanText, lang, gender, ageGroup, voiceTone, 1.0, token, onStart, () => finishOnce(true));
    return;
  }

  // Tight lip-sync guard after network download: allow cold line #1 only at <=0.6s, strict 0.22s afterwards
  const liveSec = getLiveTime ? getLiveTime() : null;
  const graceWindow = typeof segStartSec === 'number' && segStartSec <= 0.6 ? 0.85 : 0.22;
  if (liveSec !== null && typeof segEndSec === 'number' && liveSec > segEndSec + graceWindow) {
    finishOnce(false);
    return;
  }

  const actualDurationSec = fetched.durationSec && fetched.durationSec > 0.25 ? fetched.durationSec : estimatedSec;
  let windowSec =
    typeof targetWindowSec === 'number' && targetWindowSec > 0.45
      ? targetWindowSec
      : actualDurationSec;

  const lagSec =
    liveSec !== null && typeof segStartSec === 'number' && liveSec > segStartSec + 0.08
      ? liveSec - segStartSec
      : 0;
  if (lagSec > 0 && typeof segEndSec === 'number') {
    windowSec = Math.max(0.45, Math.min(windowSec, segEndSec - liveSec! + 0.06));
  }

  let computedRate = actualDurationSec / windowSec;
  if (typeof speakerWordsPerSec === 'number' && speakerWordsPerSec >= 3.0) {
    computedRate = Math.max(computedRate, 1.12);
  }
  const gentleSyncRate = Math.min(1.42, Math.max(0.95, computedRate));

  // Primary: HTMLAudioElement (supports preservesPitch cleanly and honors user gesture unlock)
  const audio = getOrCreateSharedAudio();
  if (audio && fetched.url) {
    try {
      audio.src = fetched.url;
      if (!(fetched.durationSec && fetched.durationSec > 0) && !(audio.duration > 0)) {
        await new Promise<void>((res) => {
          const onMeta = () => {
            audio.removeEventListener('loadedmetadata', onMeta);
            res();
          };
          audio.addEventListener('loadedmetadata', onMeta);
          window.setTimeout(onMeta, 120);
        });
      }
      if (activeUtteranceToken !== token || activeOwnerId !== ownerId) {
        finishOnce(false);
        return;
      }

      const finalDur =
        fetched.durationSec && fetched.durationSec > 0.25
          ? fetched.durationSec
          : audio.duration > 0.25 && Number.isFinite(audio.duration)
          ? audio.duration
          : actualDurationSec;
      const microRate = Math.min(1.42, Math.max(0.95, finalDur / windowSec));
      const aAny = audio as HTMLAudioElement & {
        preservesPitch?: boolean;
        webkitPreservesPitch?: boolean;
        mozPreservesPitch?: boolean;
      };
      aAny.preservesPitch = true;
      aAny.webkitPreservesPitch = true;
      aAny.mozPreservesPitch = true;

      audio.playbackRate = Number.isFinite(microRate) ? microRate : gentleSyncRate;
      audio.volume = 1;
      audio.muted = false;
      audio.onended = () => {
        if (activeUtteranceToken === token) finishOnce(true);
      };
      audio.onerror = () => {
        if (activeUtteranceToken === token) {
          speakViaWebSpeech(cleanText, lang, gender, ageGroup, voiceTone, gentleSyncRate, token, onStart, () => finishOnce(true));
        } else {
          finishOnce(false);
        }
      };

      await audio.play();
      // CRITICAL: Only emit onStart (which reveals activeSubtitle) AFTER audio playback actually started!
      if (activeUtteranceToken === token && activeOwnerId === ownerId) {
        onStart?.();
      }
      return;
    } catch {
      if (activeUtteranceToken !== token || activeOwnerId !== ownerId) {
        finishOnce(false);
        return;
      }
    }
  }

  // Secondary: Web Audio API decoded AudioBuffer playback if shared AudioContext is running
  const ctx = dubPlaybackCtx;
  if (ctx && fetched.arrayBuffer && ctx.state === 'running') {
    try {
      const decoded = await ctx.decodeAudioData(fetched.arrayBuffer.slice(0));
      if (activeUtteranceToken !== token || activeOwnerId !== ownerId) {
        finishOnce(false);
        return;
      }
      const srcNode = ctx.createBufferSource();
      srcNode.buffer = decoded;
      srcNode.playbackRate.value = Math.min(1.42, Math.max(0.95, decoded.duration / windowSec));
      srcNode.connect(ctx.destination);
      activeBufferSource = srcNode;
      srcNode.onended = () => {
        if (activeBufferSource === srcNode) activeBufferSource = null;
        if (activeUtteranceToken === token) finishOnce(true);
      };
      onStart?.();
      srcNode.start(0);
      return;
    } catch {
      // fall through
    }
  }

  // Never show silent subtitle when browser blocked autoplay prior to first tap
  speakViaWebSpeech(cleanText, lang, gender, ageGroup, voiceTone, gentleSyncRate, token, onStart, () => finishOnce(true));
}

// ==========================================
// CLIENT-SIDE WEBVTT / JSON3 PARSER + BROWSER-IP INVIDIOUS CORS CAPTIONS + AUDIO STREAM
// ==========================================
interface ClientRawCue {
  startSec: number;
  endSec: number;
  text: string;
  speakerChange?: boolean;
  speakerLabel?: string;
  explicitGender?: VideoVoiceGender;
  explicitAge?: VideoVoiceAgeGroup;
  explicitTone?: VideoVoiceTone;
  emotion: VideoVoiceEmotion;
  breathBefore: boolean;
  wordsPerSec?: number;
}

function decodeHtmlEntitiesClient(input: string): string {
  return String(input || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseTimestampClient(raw: string): number {
  const clean = String(raw || '').trim();
  if (!clean) return 0;
  if (/^\d+(\.\d+)?s$/i.test(clean)) return parseFloat(clean);
  const parts = clean.replace(',', '.').split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function cleanCaptionClient(raw: string): string {
  return sanitizeDubSpeechTextClient(raw);
}

function detectCueMarkersClient(rawLine: string): {
  speakerChange: boolean;
  speakerLabel?: string;
  explicitGender?: VideoVoiceGender;
  explicitAge?: VideoVoiceAgeGroup;
  explicitTone?: VideoVoiceTone;
  emotion: VideoVoiceEmotion;
  breathBefore: boolean;
} {
  const s = String(rawLine || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const speakerPrefixMatch = s.match(/^(?:>>+\s*)?(?:\[([^\]]{2,26})\]|\(([^)]{2,26})\)|([A-Z][a-zA-Z0-9 ._-]{1,22}|Speaker\s*\d+|SPEAKER_\d+)\s*:)/);
  const rawTag = speakerPrefixMatch
    ? (speakerPrefixMatch[1] || speakerPrefixMatch[2] || speakerPrefixMatch[3] || '').trim()
    : '';
  const speakerLabel =
    rawTag && !/^(?:music|applause|laughter|laughing|crying|sobbing|sighs?|gasps?|whisper(?:ing)?|singing|cheering|sound|inaudible|groans)$/i.test(rawTag)
      ? rawTag.toLowerCase()
      : undefined;

  const speakerChange = Boolean(
    speakerLabel ||
      /(?:^|\s)(?:>>|—\s*|- (?=[A-Z\u0980-\u09FF\u0900-\u097F])|\[(?:woman|female|girl|man|male|boy|child|kid|speaker)[^\]]*\]|\((?:woman|female|girl|man|male|boy|child|kid|little girl|little boy)\))/i.test(s)
  );

  let explicitGender: VideoVoiceGender | undefined;
  let explicitAge: VideoVoiceAgeGroup | undefined;
  let explicitTone: VideoVoiceTone | undefined;

  if (/\[(?:child|kid|baby|toddler|little girl|little boy)[^\]]*\]|\((?:child|kid|baby|little girl|little boy)\)|\b(?:child's voice|kid says|mommy|mummy|daddy|বাচ্চা|শিশু|পিচ্চি|আম্মু|আব্বু|मम्मी|पापा|छोटा बच्चा|बच्ची)\b/i.test(s)) {
    explicitAge = 'child';
    explicitTone = 'light';
    if (/\b(boy|ছেলে|लड़का)\b/i.test(s)) explicitGender = 'male';
    else if (/\b(girl|মেয়ে|মেয়ে|लड़की|बच्ची)\b/i.test(s)) explicitGender = 'female';
  } else if (/\[(?:elder|old man|old woman|grandpa|grandma|grandfather|grandmother)[^\]]*\]|\b(?:old man|old woman|দাদু|দাদি|নানা|নানি|চাচা|दादा|दादी)\b/i.test(s)) {
    explicitAge = 'elder';
    explicitTone = 'deep';
    if (/\b(old woman|grandma|grandmother|দাদি|নানি|दादी)\b/i.test(s)) explicitGender = 'female';
    if (/\b(old man|grandpa|grandfather|দাদু|নানা|दादा)\b/i.test(s)) explicitGender = 'male';
  }

  if (/\[(?:woman|female|girl|lady|she|her|বোন|মেয়ে|মেয়ে)[^\]]*\]|\((?:woman|female|girl|little girl|lady|mom|sister)\)|\b(?:she says|her voice|i'm a girl|i am a girl|i'm a woman|i am a woman|as a woman|my husband|my boyfriend|pregnant|মেয়ে বলছি|আপু বলছি)\b/i.test(s)) {
    explicitGender = 'female';
  } else if (/\[(?:man|male|boy|guy|he|him|ছেলে|ভাই)[^\]]*\]|\((?:man|male|boy|little boy|dad|brother)\)|\b(?:he says|his voice|i'm a guy|i am a guy|i'm a man|i am a man|my wife|my girlfriend|ছেলে বলছি|ভাই বলছি)\b/i.test(s)) {
    explicitGender = 'male';
  } else if (!explicitGender && /(?:मैं|हम)\s+[^.!?\n]{0,28}(?:रही\s*(?:हूँ|हूं|थी)|गई|गयी|बोली|करती|जाती|आती|समझती|चाहती|लड़की)/i.test(s)) {
    explicitGender = 'female';
  } else if (!explicitGender && /(?:मैं|हम)\s+[^.!?\n]{0,28}(?:रहा\s*(?:हूँ|हूं|था)|गया|बोला|करता|जाता|आता|समझता|चाहता|लड़का)/i.test(s)) {
    explicitGender = 'male';
  } else if (!explicitGender && speakerLabel) {
    if (/^(priya|neha|sara|emma|olivia|sophia|alia|ayesha|fatema|tasnim|nusrat|sadia|faria|maria|lisa|jennie|riya|pooja|puja|ananya|shreya|divya|kiran|nadia|zara|tania|mom|mother|mommy|mummy|sister|girl|woman|lady|daughter|didi|apu|wife|girlfriend)$/.test(speakerLabel)) {
      explicitGender = 'female';
    } else if (/^(rahul|rohit|aman|arafat|sakib|rafi|john|alex|david|mike|james|chris|arjun|varun|dad|father|daddy|papa|brother|boy|man|guy|son|bhai|dada|husband|boyfriend)$/.test(speakerLabel)) {
      explicitGender = 'male';
    }
  }

  if (/\[(?:deep|bass|heavy|baritone|narrator|announcer)[^\]]*\]|\b(?:deep voice|ভারী কণ্ঠ|भारी आवाज़)\b/i.test(s)) {
    explicitTone = 'deep';
  } else if (/\[(?:soft|high|light|sweet|thin|gentle)[^\]]*\]|\b(?:soft voice|high pitch|পাতলা কণ্ঠ|চিকন|मीठी आवाज़)\b/i.test(s)) {
    explicitTone = 'light';
  }

  let emotion: VideoVoiceEmotion = 'neutral';
  let breathBefore = false;

  if (/\[(?:crying|sobbing|weeping|tears|sniffles)[^\]]*\]|\((?:crying|sobbing|tears)\)|[😢😭💔]|\b(?:crying|sobbing|weeping|tears in my|don't leave me|can't take this|কান্না|কাঁদ|रो रही|रो रहा|आंसू)\b/i.test(s)) {
    emotion = 'cry';
    breathBefore = true;
  } else if (/\[(?:laughter|laughing|chuckles?|giggles?)[^\]]*\]|\((?:laugh|laughter|chuckle)\)|[😂🤣😆]|\b(?:haha+|hehe+|hoho+|lol|lmao|হাসি|হাহা|हाहा|हंस)\b/i.test(s)) {
    emotion = 'laugh';
  } else if (/\[(?:sighs?|exhales?|inhales?|deep breath|gasps?|panting|breathing)[^\]]*\]|\((?:sighs?|gasps?|exhales?|inhales?)\)|\b(?:phew|sighs?|দীর্ঘশ্বাস|নিঃশ্বাস|सांस)\b/i.test(s)) {
    emotion = 'sigh';
    breathBefore = true;
  } else if (/\[(?:whisper|whispers|whispering|softly)[^\]]*\]|\((?:whispering|softly)\)|\b(?:shh+|whisper|ফিসফিস|धीरे से)\b/i.test(s)) {
    emotion = 'whisper';
    breathBefore = true;
  } else if (/\[(?:angry|shouting|yelling|screaming|furious)[^\]]*\]|\((?:shouting|angry|yelling)\)|[😡🤬]|\b(?:shut up|get out|stupid|damn it|রাগ|চুপ কর|गुस्सा)\b/i.test(s)) {
    emotion = 'angry';
  } else if (/\[(?:sad|sorrow|heartbreak)[^\]]*\]|\b(?:sorry|miss you|unfortunately|heartbroken|broken|pain|দুঃখ|মন খারাপ|কষ্ট|মাফ|दुख|दर्द)\b/i.test(s)) {
    emotion = 'sad';
  } else if (/\[(?:excited|cheering|happy|joy)[^\]]*\]|[😍🔥🥳✨]|\b(?:wow|amazing|awesome|incredible|unbelievable|yay|oh my god|omg|অসাধারণ|দারুণ|वाह|कमाल)\b/i.test(s) || /!{2,}/.test(s)) {
    emotion = 'excited';
  } else if (/\.\.\./.test(s)) {
    breathBefore = true;
  }

  return { speakerChange, speakerLabel, explicitGender, explicitAge, explicitTone, emotion, breathBefore };
}

function normalizeDedupeKeyClient(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function trimRollingPrefixClient(prevRaw: string, nextRaw: string): string {
  const prevNorm = normalizeDedupeKeyClient(prevRaw);
  const nextNorm = normalizeDedupeKeyClient(nextRaw);
  if (!prevNorm || !nextNorm) return nextRaw.trim();
  if (nextNorm === prevNorm || prevNorm.includes(nextNorm)) return '';
  if (nextNorm.startsWith(prevNorm + ' ')) {
    const prevWordCount = prevNorm.split(' ').length;
    const rawWords = nextRaw.trim().split(/\s+/);
    if (rawWords.length > prevWordCount) {
      return rawWords.slice(prevWordCount).join(' ').trim();
    }
  }
  return nextRaw.trim();
}

function parseClientVttOrJson3(rawBody: string): ClientRawCue[] {
  const body = String(rawBody || '').trim();
  if (!body) return [];

  if (body.startsWith('{')) {
    try {
      const json = JSON.parse(body);
      const events = Array.isArray(json?.events) ? json.events : [];
      const out: ClientRawCue[] = [];
      let lastNorm = '';
      let lastEnd = -10;
      for (const ev of events) {
        const segs = Array.isArray(ev?.segs) ? ev.segs : [];
        const rawCombined = segs.map((s: { utf8?: string }) => String(s?.utf8 || '')).join('');
        let text = cleanCaptionClient(rawCombined);
        if (!text) continue;
        const baseStart = Number(ev?.tStartMs || 0) / 1000;
        const durMs = Number(ev?.dDurationMs || 0);
        if (durMs > 0 && durMs < 80) continue;
        const firstOff = Number(segs.find((s: { utf8?: string }) => cleanCaptionClient(String(s?.utf8 || '')))?.tOffsetMs || 0);
        const lastOff = Number(segs[segs.length - 1]?.tOffsetMs || 0);
        const startSec = baseStart + (firstOff > 0 ? firstOff / 1000 : 0);
        const endSec = Math.max(startSec + 0.45, lastOff > 0 ? baseStart + lastOff / 1000 + 0.35 : baseStart + Math.max(1.0, durMs / 1000));
        if (lastNorm && startSec - lastEnd <= 2.5) {
          text = trimRollingPrefixClient(lastNorm, text);
          if (!text) continue;
        }
        const normKey = normalizeDedupeKeyClient(text);
        if (!normKey || (normKey === lastNorm && startSec - lastEnd <= 3.0)) continue;
        lastNorm = normKey;
        lastEnd = endSec;
        const markers = detectCueMarkersClient(rawCombined);
        const wc = text.split(/\s+/).filter(Boolean).length;
        out.push({
          startSec,
          endSec,
          text,
          speakerChange: markers.speakerChange,
          speakerLabel: markers.speakerLabel,
          explicitGender: markers.explicitGender,
          explicitAge: markers.explicitAge,
          explicitTone: markers.explicitTone,
          emotion: markers.emotion,
          breathBefore: markers.breathBefore,
          wordsPerSec: Number((wc / Math.max(0.35, endSec - startSec)).toFixed(2)),
        });
      }
      if (out.length > 0) return out;
    } catch {
      // fall through
    }
  }

  if (body.includes('-->')) {
    const out: ClientRawCue[] = [];
    const blocks = body.split(/\r?\n\r?\n/);
    let lastAddedNorm = '';
    let lastAddedEnd = -10;
    for (const block of blocks) {
      const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const timeIdx = lines.findIndex((l) => l.includes('-->'));
      if (timeIdx === -1) continue;
      const [sStr, eStrRaw] = lines[timeIdx].split('-->').map((s) => s.trim());
      const eStr = eStrRaw.split(/\s+/)[0] || eStrRaw;
      const cueStart = parseTimestampClient(sStr);
      const cueEnd = parseTimestampClient(eStr);
      if (cueEnd - cueStart < 0.08) continue;

      const payloadLines = lines.slice(timeIdx + 1);
      if (payloadLines.length === 0) continue;
      let targetLines = payloadLines;
      if (payloadLines.length >= 2 && lastAddedNorm) {
        const firstCleanNorm = normalizeDedupeKeyClient(cleanCaptionClient(payloadLines[0]));
        if (firstCleanNorm && (firstCleanNorm === lastAddedNorm || lastAddedNorm.endsWith(firstCleanNorm) || firstCleanNorm.endsWith(lastAddedNorm))) {
          targetLines = payloadLines.slice(1);
        }
      }
      const rawTargeted = targetLines.join(' ');
      let cleaned = cleanCaptionClient(rawTargeted);
      if (!cleaned) continue;
      if (lastAddedNorm && cueStart - lastAddedEnd <= 2.5) {
        cleaned = trimRollingPrefixClient(lastAddedNorm, cleaned);
        if (!cleaned) continue;
      }
      const norm = normalizeDedupeKeyClient(cleaned);
      if (!norm || (norm === lastAddedNorm && cueStart - lastAddedEnd <= 3.0)) continue;
      lastAddedNorm = norm;
      lastAddedEnd = cueEnd;

      const tsMatches = [...rawTargeted.matchAll(/<(\d{1,2}:\d{2}(?::\d{2})?\.\d{2,3})>/g)];
      let wordStart = cueStart;
      let wordEnd = cueEnd;
      if (tsMatches.length > 0) {
        const firstTag = parseTimestampClient(tsMatches[0][1]);
        const lastTag = parseTimestampClient(tsMatches[tsMatches.length - 1][1]);
        const prefix = cleanCaptionClient(rawTargeted.slice(0, tsMatches[0].index ?? 0));
        wordStart = prefix.length >= 2 ? cueStart : Math.max(cueStart, firstTag);
        wordEnd = Math.min(Math.max(wordStart + 0.4, lastTag + 0.35), Math.max(cueEnd, wordStart + 0.45));
      }
      const markers = detectCueMarkersClient(rawTargeted);
      const wc = cleaned.split(/\s+/).filter(Boolean).length;
      out.push({
        startSec: wordStart,
        endSec: wordEnd,
        text: cleaned,
        speakerChange: markers.speakerChange,
        speakerLabel: markers.speakerLabel,
        explicitGender: markers.explicitGender,
        explicitAge: markers.explicitAge,
        explicitTone: markers.explicitTone,
        emotion: markers.emotion,
        breathBefore: markers.breathBefore,
        wordsPerSec: Number((wc / Math.max(0.35, wordEnd - wordStart)).toFixed(2)),
      });
    }
    return out;
  }
  return [];
}

function mergeClientCuesToSegments(
  rawCues: ClientRawCue[],
  fallbackGender: VideoVoiceGender,
  metaContext?: { title?: string; description?: string }
): TranscriptSegment[] {
  if (rawCues.length === 0) return [];
  const merged: TranscriptSegment[] = [];

  const fullContext = `${metaContext?.title || ''} ${(metaContext?.description || '').slice(0, 400)}`;
  const explicitSpeakerLabels = new Set(rawCues.map((r) => r.speakerLabel).filter(Boolean));
  const hasTwoGendersInCaptions =
    rawCues.some((r) => r.explicitGender === 'male') && rawCues.some((r) => r.explicitGender === 'female');
  const explicitTurnsCount = rawCues.filter((r) => r.speakerChange || r.speakerLabel || r.explicitGender).length;
  const questionTurnCount = rawCues.filter((r, idx) => {
    if (!/\?$/.test(r.text.trim()) || !rawCues[idx + 1]) return false;
    const gap = rawCues[idx + 1].startSec - r.endSec;
    return gap >= 0.32 || /^(?:yes|yeah|no|wait|well|actually|i\s|it's|sure|maybe|okay|হ্যাঁ|না|আরে|আসলে|हाँ|नहीं|अरे)/i.test(rawCues[idx + 1].text.trim());
  }).length;
  const hasTrueCoedHint = /\b(couple|husband and wife|boyfriend and girlfriend|brother and sister|he and she|mom and dad|mom and son|dad and daughter)\b/i.test(fullContext);
  const isMultiSpeakerScene =
    explicitSpeakerLabels.size >= 2 ||
    hasTwoGendersInCaptions ||
    explicitTurnsCount >= 3 ||
    questionTurnCount >= 3 ||
    hasTrueCoedHint;
  const hasChildInScene = /\b(kid|kids|child|children|baby|toddler|little boy|little girl|mommy|mummy|daddy|বাচ্চা|শিশু|बच्चा|बच्ची)\b/i.test(
    `${fullContext} ${rawCues.slice(0, 50).map((r) => r.text).join(' ')}`
  );
  const sceneCastSize = isMultiSpeakerScene
    ? Math.max(
        2,
        Math.min(
          4,
          explicitSpeakerLabels.size >= 3 || /\b(friends|family|squad|group|debate|panel|team)\b/i.test(fullContext)
            ? 3
            : 2
        )
      )
    : 1;

  interface CastSlot {
    speakerId: number;
    gender: VideoVoiceGender;
    ageGroup: VideoVoiceAgeGroup;
    voiceTone: VideoVoiceTone;
    hasExplicitGender?: boolean;
  }

  const speakerDirectory = new Map<string, CastSlot>();
  const castSlots: CastSlot[] = [];
  const otherGender: VideoVoiceGender = fallbackGender === 'male' ? 'female' : 'male';
  const tonesCycle: VideoVoiceTone[] = ['medium', 'light', 'deep'];

  for (let i = 0; i < sceneCastSize; i++) {
    // Only assign opposite gender to slot 1+ when explicit co-ed evidence exists; never randomly flip single-gender speakers!
    const slotGender: VideoVoiceGender =
      i === 0
        ? fallbackGender
        : hasTrueCoedHint || hasTwoGendersInCaptions
        ? i % 2 === 1
          ? otherGender
          : fallbackGender
        : fallbackGender;
    const slotAge: VideoVoiceAgeGroup = i === sceneCastSize - 1 && hasChildInScene && i > 0 ? 'child' : 'adult';
    castSlots.push({
      speakerId: i,
      gender: slotGender,
      ageGroup: slotAge,
      voiceTone: slotAge === 'child' ? 'light' : tonesCycle[i % tonesCycle.length],
    });
  }

  let nextCustomId = castSlots.length;
  let activeCastCursor = 0;

  const allocProfile = (cue: ClientRawCue, prevText: string, prevEnd: number, curSpeaker: CastSlot): CastSlot => {
    if (cue.speakerLabel) {
      const existing = speakerDirectory.get(cue.speakerLabel);
      if (existing) return existing;
      const idx = speakerDirectory.size;
      const base = castSlots[idx % castSlots.length];
      const prof: CastSlot = {
        speakerId: idx < castSlots.length ? base.speakerId : nextCustomId++,
        gender: cue.explicitGender || (idx === 0 ? fallbackGender : idx % 2 === 1 ? otherGender : fallbackGender),
        ageGroup: cue.explicitAge || 'adult',
        voiceTone: cue.explicitTone || tonesCycle[idx % tonesCycle.length],
        hasExplicitGender: Boolean(cue.explicitGender),
      };
      speakerDirectory.set(cue.speakerLabel, prof);
      return prof;
    }

    if (cue.explicitGender && cue.explicitGender !== curSpeaker.gender) {
      const matching = castSlots.find((c) => c.gender === cue.explicitGender && (!cue.explicitAge || c.ageGroup === cue.explicitAge));
      if (matching) {
        activeCastCursor = matching.speakerId;
        return { ...matching, hasExplicitGender: true };
      }
      const created: CastSlot = {
        speakerId: nextCustomId++,
        gender: cue.explicitGender,
        ageGroup: cue.explicitAge || 'adult',
        voiceTone: cue.explicitTone || 'medium',
        hasExplicitGender: true,
      };
      castSlots.push(created);
      activeCastCursor = created.speakerId;
      return created;
    }

    if (cue.explicitAge && cue.explicitAge !== curSpeaker.ageGroup) {
      const matching = castSlots.find((c) => c.ageGroup === cue.explicitAge);
      if (matching) {
        activeCastCursor = matching.speakerId;
        return { ...matching, hasExplicitGender: Boolean(cue.explicitGender || matching.hasExplicitGender) };
      }
      return {
        speakerId: nextCustomId++,
        gender: cue.explicitGender || curSpeaker.gender,
        ageGroup: cue.explicitAge,
        voiceTone: cue.explicitAge === 'child' ? 'light' : 'deep',
        hasExplicitGender: Boolean(cue.explicitGender),
      };
    }

    const gap = cue.startSec - prevEnd;
    const prevEndedQuestion = /\?$/.test(prevText.trim());
    const prevEndedSentence = /[.?!।]$/.test(prevText.trim());
    const looksLikeReplyOpening = /^(?:yes|yeah|yep|no|nope|nah|wait|hold on|hey|bro|dude|listen|well|actually|seriously|really|what\?|why\?|excuse me|হ্যাঁ|না|আরে|শোনো|আসলে|সত্যি|हाँ|नहीं|अरे|सुनो|सच में|क्या बात)/i.test(cue.text.trim());

    const implicitTurn =
      isMultiSpeakerScene &&
      castSlots.length > 1 &&
      ((prevEndedQuestion && gap >= 0.22) ||
        (prevEndedSentence && looksLikeReplyOpening && gap >= 0.25) ||
        (prevEndedSentence && gap >= 0.92));

    if (cue.speakerChange || implicitTurn) {
      activeCastCursor = (activeCastCursor + 1) % castSlots.length;
      const nextSlot = castSlots[activeCastCursor];
      return {
        ...nextSlot,
        gender: cue.explicitGender || nextSlot.gender,
        ageGroup: cue.explicitAge || nextSlot.ageGroup,
        voiceTone: cue.explicitTone || nextSlot.voiceTone,
        hasExplicitGender: Boolean(cue.explicitGender),
      };
    }

    return {
      ...curSpeaker,
      gender: cue.explicitGender || curSpeaker.gender,
      ageGroup: cue.explicitAge || curSpeaker.ageGroup,
      voiceTone: cue.explicitTone || curSpeaker.voiceTone,
      hasExplicitGender: Boolean(cue.explicitGender || curSpeaker.hasExplicitGender),
    };
  };

  let active = allocProfile(rawCues[0], '', 0, castSlots[0]);
  let curStart = rawCues[0].startSec;
  let curEnd = rawCues[0].endSec;
  let curEmotion: VideoVoiceEmotion = rawCues[0].emotion || 'neutral';
  let curBreath = Boolean(rawCues[0].breathBefore);
  let curBuf: string[] = [];

  const flush = () => {
    if (curBuf.length === 0) return;
    let text = sanitizeDubSpeechTextClient(curBuf.join(' '));
    if (!text) return;
    const prevSeg = merged[merged.length - 1];
    if (prevSeg && curStart - prevSeg.endSec <= 3.0) {
      text = trimRollingPrefixClient(prevSeg.originalText, text);
      if (!text) return;
      const prevNorm = normalizeDedupeKeyClient(prevSeg.originalText);
      const curNorm = normalizeDedupeKeyClient(text);
      if (!curNorm || curNorm === prevNorm || prevNorm.endsWith(curNorm)) return;
    }
    const safeEnd = Math.max(curStart + 0.45, curEnd);
    const wc = text.split(/\s+/).filter(Boolean).length;
    merged.push({
      startSec: Number(curStart.toFixed(2)),
      endSec: Number(safeEnd.toFixed(2)),
      originalText: text,
      translatedText: '',
      gender: active.gender,
      ageGroup: active.ageGroup,
      voiceTone: active.voiceTone,
      speakerId: active.speakerId,
      emotion: curEmotion,
      breathBefore: curBreath,
      wordsPerSec: Number((wc / Math.max(0.4, safeEnd - curStart)).toFixed(2)),
      audioVerifiedGender: Boolean(active.hasExplicitGender),
    });
  };

  for (const seg of rawCues) {
    const clean = seg.text.trim();
    if (!clean) continue;

    if (curBuf.length === 0) {
      active = allocProfile(seg, '', 0, active);
      curStart = seg.startSec;
      curEnd = seg.endSec;
      curEmotion = seg.emotion || 'neutral';
      curBreath = Boolean(seg.breathBefore);
      curBuf.push(clean);
      continue;
    }

    const prevLine = curBuf[curBuf.length - 1] || '';
    const candidate = allocProfile(seg, prevLine, curEnd, active);
    const preview = `${curBuf.join(' ')} ${clean}`;
    const gap = seg.startSec - curEnd;
    const span = seg.endSec - curStart;
    const ended = /[.?!।]$/.test(prevLine);
    const flipped =
      seg.speakerChange ||
      candidate.speakerId !== active.speakerId ||
      candidate.gender !== active.gender ||
      candidate.ageGroup !== active.ageGroup ||
      (seg.emotion && seg.emotion !== 'neutral' && seg.emotion !== curEmotion);
    if (flipped || gap > 0.52 || ended || preview.length > 62 || span > 3.1) {
      flush();
      active = candidate;
      curStart = seg.startSec;
      curEnd = seg.endSec;
      curEmotion = seg.emotion || 'neutral';
      curBreath = Boolean(seg.breathBefore);
      curBuf = [clean];
    } else {
      curBuf.push(clean);
      curEnd = Math.max(curEnd, seg.endSec);
    }
  }
  flush();
  return merged.slice(0, 8000);
}

async function getBrowserCorsInvidiousHosts(): Promise<string[]> {
  const now = Date.now();
  if (now < cachedBrowserCorsHosts.expiresAt) return cachedBrowserCorsHosts.hosts;
  const defaults = [
    'https://yt.chocolatemoo53.com',
    'https://inv.nadeko.net',
    'https://invidious.nerdvpn.de',
    'https://inv.tux.pizza',
  ];
  try {
    const res = await fetch('https://api.invidious.io/instances.json?sort_by=health', {
      signal: AbortSignal.timeout(2000),
    });
    if (res.ok) {
      const list = (await res.json()) as Array<[string, { type?: string; cors?: boolean; api?: boolean; uri?: string }]>;
      const dynamic: string[] = [];
      for (const item of list) {
        const domain = item?.[0] || '';
        const meta = item?.[1];
        if (meta?.type === 'https' && meta?.cors === true && meta?.api === true && meta?.uri && !domain.includes('.onion')) {
          dynamic.push(meta.uri.replace(/\/+$/, ''));
        }
        if (dynamic.length >= 6) break;
      }
      const combined = Array.from(new Set([...dynamic, ...defaults])).slice(0, 8);
      cachedBrowserCorsHosts = { hosts: combined, expiresAt: now + 10 * 60 * 1000 };
      return combined;
    }
  } catch {
    // keep defaults
  }
  cachedBrowserCorsHosts = { hosts: defaults, expiresAt: now + 2 * 60 * 1000 };
  return defaults;
}

const ytAudioStreamInflight = new Map<string, Promise<string | null>>();

const PIPED_CORS_HOSTS = [
  'https://api.piped.private.coffee',
  'https://pipedapi.ducks.party',
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
];

async function fetchBrowserYoutubeAudioStream(youtubeId: string): Promise<string | null> {
  if (!youtubeId || !/^[A-Za-z0-9_-]{6,20}$/.test(youtubeId)) return null;
  if (ytAudioStreamCache.has(youtubeId)) return ytAudioStreamCache.get(youtubeId) || null;
  const inflight = ytAudioStreamInflight.get(youtubeId);
  if (inflight) return inflight;

  const job = (async () => {
    const raceAbort = new AbortController();
    const raceSignal = raceAbort.signal;

    // 1. Same-origin server Range audio proxy first (avoid blasting 6 third-party hosts unnecessarily)
    try {
      const proxyUrl = `/api/video/audio-stream/${encodeURIComponent(youtubeId)}`;
      const probe = await fetch(proxyUrl, {
        headers: { Range: 'bytes=0-1023' },
        signal: AbortSignal.any([raceSignal, AbortSignal.timeout(4000)]),
      });
      if (probe.ok || probe.status === 206) {
        setBoundedMapEntry(ytAudioStreamCache, youtubeId, proxyUrl, 60);
        return proxyUrl;
      }
    } catch {
      // Fallback to CORS Piped/Invidious pair if server proxy fails
    }

    const invHosts = await getBrowserCorsInvidiousHosts();

    const tryPipedAudio = async (host: string): Promise<string> => {
      const res = await fetch(`${host}/streams/${youtubeId}`, {
        signal: AbortSignal.any([raceSignal, AbortSignal.timeout(3400)]),
      });
      if (!res.ok) throw new Error('piped fail');
      const j = (await res.json()) as {
        audioStreams?: Array<{ url?: string; bitrate?: number }>;
      };
      const audios = (Array.isArray(j?.audioStreams) ? j.audioStreams : [])
        .filter((a) => a?.url)
        .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0));
      const picked = audios[0]?.url ? String(audios[0].url) : '';
      if (!picked) throw new Error('no piped audio');
      const probe = await fetch(picked, {
        headers: { Range: 'bytes=0-1023' },
        signal: AbortSignal.any([raceSignal, AbortSignal.timeout(2400)]),
      });
      if (!probe.ok && probe.status !== 206) throw new Error('piped audio cors fail');
      return picked;
    };

    const tryInvidiousAudio = async (host: string): Promise<string> => {
      const res = await fetch(`${host}/api/v1/videos/${youtubeId}`, {
        signal: AbortSignal.any([raceSignal, AbortSignal.timeout(2600)]),
      });
      if (!res.ok) throw new Error('invidious audio fail');
      const json = (await res.json()) as {
        adaptiveFormats?: Array<{ type?: string; url?: string; bitrate?: string | number }>;
      };
      const audios = (json?.adaptiveFormats || [])
        .filter((f) => String(f?.type || '').startsWith('audio/') && f?.url)
        .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0));
      const pickedUrl = audios[0]?.url ? String(audios[0].url) : '';
      if (!pickedUrl) throw new Error('no audio url');
      const probe = await fetch(pickedUrl, {
        headers: { Range: 'bytes=0-1023' },
        signal: AbortSignal.any([raceSignal, AbortSignal.timeout(2200)]),
      });
      if (!probe.ok && probe.status !== 206) throw new Error('invidious audio cors fail');
      return pickedUrl;
    };

    try {
      const winner = await Promise.any([
        ...PIPED_CORS_HOSTS.slice(0, 2).map((h) => tryPipedAudio(h)),
        ...invHosts.slice(0, 2).map((h) => tryInvidiousAudio(h)),
      ]);
      raceAbort.abort();
      setBoundedMapEntry(ytAudioStreamCache, youtubeId, winner, 60);
      return winner;
    } catch {
      raceAbort.abort();
      return null;
    }
  })().finally(() => {
    ytAudioStreamInflight.delete(youtubeId);
  });

  ytAudioStreamInflight.set(youtubeId, job);
  return job;
}

async function tryClientDirectYouTubeCaptions(opts: {
  youtubeId: string;
  targetLang: 'bn' | 'hi';
  fallbackGender: VideoVoiceGender;
  title?: string;
  description?: string;
  creatorName?: string;
}): Promise<TranscriptPayload | null> {
  const hosts = await getBrowserCorsInvidiousHosts();

  const buildPayload = async (
    rawCues: ClientRawCue[],
    pickedCode: string,
    origCode: string,
    origIsAsr: boolean,
    effectiveTitle?: string,
    effectiveCreator?: string
  ): Promise<TranscriptPayload> => {
    if (
      isMusicOrSongOrRemixVideo({
        title: effectiveTitle || opts.title,
        description: opts.description,
        creatorName: effectiveCreator || opts.creatorName,
      })
    ) {
      return {
        hasTimestampedCaptions: false,
        hasSpeech: false,
        isMusicVideo: true,
        sourceLang: pickedCode || origCode || 'auto',
        spokenLanguage: 'other',
        detectedSourceLang: 'other',
        detectedGender: opts.fallbackGender,
        targetLang: opts.targetLang,
        hasMoreChunks: false,
        fetchedWindows: [[0, 999999]],
        segments: [],
      };
    }
    const effectiveGender = detectSpeakerGenderHint({
      title: effectiveTitle || opts.title,
      description: opts.description,
      creatorName: effectiveCreator || opts.creatorName,
    });
    const segments = mergeClientCuesToSegments(rawCues, effectiveGender || opts.fallbackGender, {
      title: effectiveTitle || opts.title,
      description: opts.description,
    });
    const translatedFirst = await translateSegmentRange(
      segments,
      0,
      Math.min(25, segments.length),
      opts.targetLang
    );
    const sampleText = rawCues.slice(0, 20).map((c) => c.text).join(' ');
    const sampleLetters = (sampleText.match(/\p{L}/gu) || []).length;
    const sampleBn = (sampleText.match(/[\u0980-\u09FF]/g) || []).length;
    const sampleHi = (sampleText.match(/[\u0900-\u0963\u0966-\u097F]/g) || []).length;
    const titleStr = effectiveTitle || opts.title || '';
    const titleBn = (titleStr.match(/[\u0980-\u09FF]/g) || []).length;
    const titleHi = (titleStr.match(/[\u0900-\u0963\u0966-\u097F]/g) || []).length;

    // NEVER let a fan-added manual bn/hi subtitle flip foreign videos to 'original' mid-video!
    let detectedSourceLang: DetectedVideoSourceLang = 'other';
    if (
      (origCode.startsWith('bn') && (origIsAsr || titleBn >= 3 || (sampleBn >= 6 && sampleBn / Math.max(1, sampleLetters) >= 0.35))) ||
      (sampleBn >= 6 && sampleBn / Math.max(1, sampleLetters) >= 0.4)
    ) {
      detectedSourceLang = 'bn';
    } else if (
      (origCode.startsWith('hi') && (origIsAsr || titleHi >= 3 || (sampleHi >= 6 && sampleHi / Math.max(1, sampleLetters) >= 0.35))) ||
      (sampleHi >= 6 && sampleHi / Math.max(1, sampleLetters) >= 0.4)
    ) {
      detectedSourceLang = 'hi';
    } else {
      detectedSourceLang = detectVideoSourceLanguageHint({ title: titleStr });
    }

    return {
      hasTimestampedCaptions: translatedFirst.length > 0,
      hasSpeech: translatedFirst.length > 0,
      sourceLang: pickedCode || origCode || 'auto',
      spokenLanguage: (origCode || pickedCode || 'other').toLowerCase().split('-')[0],
      detectedSourceLang,
      detectedGender: effectiveGender || opts.fallbackGender,
      targetLang: opts.targetLang,
      hasMoreChunks: false,
      fetchedWindows: [[0, 999999]],
      segments: translatedFirst,
    };
  };

  const tryPipedHost = async (host: string): Promise<TranscriptPayload> => {
    const res = await fetch(`${host}/streams/${opts.youtubeId}`, {
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) throw new Error('piped cap fail');
    const json = (await res.json()) as {
      title?: string;
      uploader?: string;
      subtitles?: Array<{ code?: string; name?: string; url?: string; autoGenerated?: boolean }>;
    };

    const subs = Array.isArray(json?.subtitles) ? json.subtitles : [];
    if (subs.length === 0) throw new Error('piped no subs');

    const autoSub = subs.find((s) => Boolean(s?.autoGenerated));
    const nonTargetOrig = subs.find((s) => !String(s?.code || '').toLowerCase().startsWith(opts.targetLang));
    const enSub = subs.find((s) => /^en/i.test(String(s?.code || '')));
    const targetSub = subs.find((s) =>
      String(s?.code || '').toLowerCase().startsWith(opts.targetLang)
    );
    const origTrack = autoSub || enSub || nonTargetOrig || subs[0];
    const candidates = Array.from(new Set([origTrack, enSub, targetSub, subs[0]].filter(Boolean))).slice(0, 3);

    for (const picked of candidates) {
      const subUrl = String(picked?.url || '').trim();
      if (!subUrl) continue;
      const vttRes = await fetch(subUrl, { signal: AbortSignal.timeout(3500) });
      if (!vttRes.ok) continue;
      const rawCues = parseClientVttOrJson3(await vttRes.text());
      if (rawCues.length < 3) continue;
      const origCode = String(origTrack?.code || '').toLowerCase();
      return buildPayload(
        rawCues,
        String(picked?.code || origCode || 'auto'),
        origCode,
        Boolean(autoSub),
        json?.title,
        json?.uploader
      );
    }
    throw new Error('piped empty vtt');
  };

  const tryOneHost = async (host: string): Promise<TranscriptPayload> => {
    const capRes = await fetch(`${host}/api/v1/captions/${opts.youtubeId}`, {
      signal: AbortSignal.timeout(2500),
    });
    if (!capRes.ok) throw new Error('cap list fail');
    const capJson = (await capRes.json()) as {
      captions?: Array<{ label?: string; languageCode?: string; language_code?: string; url?: string }>;
    };
    const captions = Array.isArray(capJson?.captions) ? capJson.captions : [];
    if (captions.length === 0) throw new Error('no captions');

    const asrTrack = captions.find((c) => /auto-generated|\(auto\)/i.test(String(c?.label || '')));
    const origTrack =
      asrTrack ||
      (captions.length > 3
        ? captions.find((c) => /^en/i.test(String(c?.languageCode || c?.language_code || '')))
        : undefined) ||
      captions.find((c) => !/translated/i.test(String(c?.label || ''))) ||
      captions[0];
    const targetTrack = captions.find((c) =>
      String(c?.languageCode || c?.language_code || '').toLowerCase().startsWith(opts.targetLang)
    );
    const enTrack = captions.find((c) =>
      String(c?.languageCode || c?.language_code || '').toLowerCase().startsWith('en')
    );
    const candidates = Array.from(new Set([origTrack, enTrack, targetTrack, captions[0]].filter(Boolean))).slice(0, 3);

    for (const picked of candidates) {
      const relUrl = String(picked?.url || '').trim();
      if (!relUrl) continue;
      const fullUrl = relUrl.startsWith('http') ? relUrl : `${host}${relUrl.startsWith('/') ? '' : '/'}${relUrl}`;
      const vttRes = await fetch(fullUrl, { signal: AbortSignal.timeout(2600) });
      if (!vttRes.ok) continue;
      const rawCues = parseClientVttOrJson3(await vttRes.text());
      if (rawCues.length < 3) continue;

      const origCode = String(origTrack?.languageCode || origTrack?.language_code || '').toLowerCase();
      return buildPayload(
        rawCues,
        String(picked?.languageCode || picked?.language_code || origCode || 'auto'),
        origCode,
        Boolean(asrTrack)
      );
    }
    throw new Error('empty vtt');
  };

  try {
    return await Promise.any([
      ...PIPED_CORS_HOSTS.slice(0, 3).map((h) => tryPipedHost(h)),
      ...hosts.slice(0, 4).map((h) => tryOneHost(h)),
    ]);
  } catch {
    return null;
  }
}

async function translateSegmentRange(
  segments: TranscriptSegment[],
  startIdx: number,
  count: number,
  targetLang: 'bn' | 'hi'
): Promise<TranscriptSegment[]> {
  const endIdx = Math.min(segments.length, startIdx + count);
  const needsIdx: number[] = [];
  for (let i = startIdx; i < endIdx; i++) {
    const seg = segments[i];
    if (!seg.translatedText || !isTranslatedForTarget(seg.translatedText, targetLang)) {
      needsIdx.push(i);
    }
  }
  if (needsIdx.length === 0) return segments;

  const updated = segments.map((s) => ({ ...s }));
  const remaining: number[] = [];

  // Primary: reliable server-side batch translation (chunks of 25) so multi-line alignment NEVER corrupts or falls back to original!
  for (let offset = 0; offset < needsIdx.length; offset += 25) {
    const chunkIdx = needsIdx.slice(offset, offset + 25);
    let batchSucceeded = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch('/api/translate/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(7500),
          body: JSON.stringify({
            targetLang,
            items: chunkIdx.map((segIdx) => ({
              id: String(segIdx),
              text: updated[segIdx].originalText,
            })),
          }),
        });
        if (res.ok) {
          const batchJson = (await res.json()) as {
            results?: Array<{ id?: string; translatedText?: string }>;
          };
          for (const item of batchJson.results || []) {
            const idx = Number(item.id);
            const t = sanitizeDubSpeechTextClient(String(item.translatedText || ''));
            if (Number.isInteger(idx) && updated[idx] && t && isTranslatedForTarget(t, targetLang)) {
              updated[idx].translatedText = t;
            }
          }
          batchSucceeded = true;
          break;
        }
      } catch {
        if (attempt === 0) await new Promise((r) => window.setTimeout(r, 280));
      }
    }
    if (!batchSucceeded || chunkIdx.some((idx) => !isTranslatedForTarget(updated[idx].translatedText, targetLang))) {
      for (const idx of chunkIdx) {
        if (!updated[idx].translatedText || !isTranslatedForTarget(updated[idx].translatedText, targetLang)) {
          remaining.push(idx);
        }
      }
    }
  }

  // Fallback for any stubborn items: direct per-phrase translation in chunks of 8 (no hard cap so late dialogue never drops)
  if (remaining.length > 0) {
    for (let rOff = 0; rOff < remaining.length; rOff += 8) {
      await Promise.all(
        remaining.slice(rOff, rOff + 8).map(async (segIdx) => {
          const single = await translateSingleDirect(updated[segIdx].originalText, targetLang).catch(() => null);
          const cleanSingle = single ? sanitizeDubSpeechTextClient(single) : '';
          if (cleanSingle && isTranslatedForTarget(cleanSingle, targetLang)) {
            updated[segIdx].translatedText = cleanSingle;
          }
        })
      );
    }
  }
  return updated;
}

function buildSpeakerHintClient(segments: TranscriptSegment[]): string {
  const seen = new Map<number, TranscriptSegment>();
  for (const s of segments) {
    const id = s.speakerId ?? 0;
    if (!seen.has(id)) seen.set(id, s);
  }
  return Array.from(seen.values())
    .slice(0, 6)
    .map((s) => `Speaker ${s.speakerId ?? 0}: ${s.gender || 'male'} ${s.ageGroup || 'adult'} (${s.voiceTone || 'medium'})`)
    .join('; ');
}

function mergeFetchedWindows(
  existing: Array<[number, number]> | undefined,
  nextWin: [number, number]
): Array<[number, number]> {
  const all = [...(existing || []), nextWin]
    .map(([a, b]): [number, number] => [Math.max(0, a), Math.max(a + 1, b)])
    .sort((x, y) => x[0] - y[0]);
  const out: Array<[number, number]> = [];
  for (const w of all) {
    const last = out[out.length - 1];
    if (last && w[0] <= last[1] + 1) {
      last[1] = Math.max(last[1], w[1]);
    } else {
      out.push([w[0], w[1]]);
    }
  }
  return out;
}

function findNextUnfetchedWindowStart(
  timeSec: number,
  payload: TranscriptPayload
): number | null {
  const wins = payload.fetchedWindows;
  if (!wins || wins.length === 0) return null;
  const dur = payload.durationSec;

  // Check if current playback time itself landed outside fetched windows (e.g. forward seek)
  const containing = wins.find(([a, b]) => timeSec >= a - 0.5 && timeSec <= b);
  if (!containing) {
    if (dur && timeSec >= dur - 1.2) return null;
    return Math.max(0, Math.floor(timeSec));
  }

  // Rolling lookahead: immediately fetch chunk #2 after fast 0-10s opener, else 20s before end of current window
  const endEdge = containing[1];
  if (endEdge >= 999990) return null;
  if (payload.hasMoreChunks === false && dur && endEdge >= dur - 1) return null;
  if (dur && endEdge >= dur - 1) return null;
  const lookaheadLead = endEdge <= 18 ? 20 : 20;
  if (timeSec >= endEdge - lookaheadLead) {
    const nextCovered = wins.some(([a, b]) => endEdge + 2 >= a && endEdge + 2 <= b);
    if (!nextCovered) {
      return Math.max(0, Math.floor(endEdge));
    }
  }
  return null;
}

function mergeChunkSegmentsIntoPayload(
  base: TranscriptPayload,
  incoming: TranscriptSegment[],
  chunkStartSec: number,
  chunkEndSec: number,
  hasMoreChunks: boolean,
  durationSec?: number
): TranscriptPayload {
  const nextWindows = mergeFetchedWindows(base.fetchedWindows, [
    chunkStartSec,
    hasMoreChunks ? chunkEndSec : Math.max(chunkEndSec, durationSec || chunkEndSec),
  ]);

  const keptExisting = base.segments.filter(
    (s) => s.startSec < chunkStartSec - 0.25 || s.startSec >= chunkEndSec + 0.25
  );
  const combined = [...keptExisting, ...incoming].sort((a, b) => a.startSec - b.startSec);

  const deduped: TranscriptSegment[] = [];
  for (const seg of combined) {
    const prev = deduped[deduped.length - 1];
    if (prev && seg.startSec - prev.endSec <= 2.5) {
      const pNorm = normalizeDedupeKeyClient(prev.originalText || prev.translatedText);
      const cNorm = normalizeDedupeKeyClient(seg.originalText || seg.translatedText);
      if (cNorm && pNorm && (cNorm === pNorm || pNorm.endsWith(cNorm))) continue;
    }
    deduped.push(seg);
  }

  return {
    ...base,
    hasTimestampedCaptions: base.hasTimestampedCaptions || deduped.length > 0,
    hasSpeech: base.hasSpeech || deduped.length > 0,
    chunkEndSec: Math.max(base.chunkEndSec || 0, chunkEndSec),
    hasMoreChunks,
    durationSec: durationSec || base.durationSec,
    fetchedWindows: nextWindows,
    segments: deduped.slice(0, 8000),
  };
}

export async function fetchVideoTranscript(opts: {
  dubKey: string;
  videoId?: string | null;
  youtubeId?: string | null;
  mediaUrl?: string | null;
  targetLang: 'bn' | 'hi';
  title?: string;
  description?: string;
  creatorName?: string;
}): Promise<TranscriptPayload | null> {
  const cleanKey = String(opts.dubKey || '').trim();
  if (!cleanKey) return null;
  const cacheKey = `v12:${cleanKey}:${opts.targetLang}`;
  const cached = transcriptCache.get(cacheKey);
  if (cached) {
    if (cached.detectedSourceLang) setVideoDetectedSourceLang(cleanKey, cached.detectedSourceLang);
    if (cached.detectedGender) setDetectedVideoVoiceGender(cleanKey, cached.detectedGender);
    return cached;
  }

  if (isMusicOrSongOrRemixVideo(opts)) {
    const musicPayload: TranscriptPayload = {
      hasTimestampedCaptions: false,
      hasSpeech: false,
      isMusicVideo: true,
      sourceLang: 'other',
      spokenLanguage: 'other',
      detectedSourceLang: 'other',
      detectedGender: detectSpeakerGenderHint(opts),
      targetLang: opts.targetLang,
      hasMoreChunks: false,
      fetchedWindows: [[0, 999999]],
      segments: [],
    };
    transcriptCache.set(cacheKey, musicPayload);
    return musicPayload;
  }

  const pending = transcriptInflight.get(cacheKey);
  if (pending) return pending;

  const task = (async () => {
    const hintGender = detectSpeakerGenderHint(opts);

    // Primary: Server Gemini Audio-Aware Multimodal Diarization (only when backend enabled)
    const serverPromise = (async (): Promise<TranscriptPayload | null> => {
      if (!isMotherlandServerAvailable()) return null;
      try {
        const res = await fetch('/api/video/transcript', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(16000),
          body: JSON.stringify({
            videoId: opts.videoId || cleanKey,
            youtubeId: opts.youtubeId || undefined,
            mediaUrl: opts.mediaUrl || undefined,
            targetLang: opts.targetLang,
            title: opts.title || undefined,
            description: opts.description || undefined,
            creatorName: opts.creatorName || undefined,
          }),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as TranscriptPayload;
        if (data.detectedSourceLang) setVideoDetectedSourceLang(cleanKey, data.detectedSourceLang);
        if (data.detectedGender) setDetectedVideoVoiceGender(cleanKey, data.detectedGender);
        if (data.isMusicVideo) {
          return {
            ...data,
            hasTimestampedCaptions: false,
            hasSpeech: false,
            isMusicVideo: true,
            hasMoreChunks: false,
            fetchedWindows: [[0, 999999]],
            segments: [],
          };
        }
        const initialWinEnd =
          typeof data.chunkEndSec === 'number' && data.chunkEndSec > 0
            ? data.chunkEndSec
            : data.hasMoreChunks
            ? 24
            : 999999;
        const withWindows: TranscriptPayload = {
          ...data,
          fetchedWindows: [[data.chunkStartSec ?? 0, initialWinEnd]],
        };
        if (withWindows.hasTimestampedCaptions && Array.isArray(withWindows.segments) && withWindows.segments.length > 0) {
          const translatedFirst = await translateSegmentRange(
            withWindows.segments,
            0,
            Math.min(25, withWindows.segments.length),
            opts.targetLang
          );
          return { ...withWindows, segments: translatedFirst };
        }
        return withWindows;
      } catch {
        return null;
      }
    })();

    const serverResult = await serverPromise;
    if (
      serverResult &&
      (serverResult.isMusicVideo ||
        (serverResult.hasTimestampedCaptions && serverResult.segments.length > 0) ||
        serverResult.hasSpeech === false ||
        serverResult.hasMoreChunks)
    ) {
      if (serverResult.detectedSourceLang) setVideoDetectedSourceLang(cleanKey, serverResult.detectedSourceLang);
      if (serverResult.detectedGender) setDetectedVideoVoiceGender(cleanKey, serverResult.detectedGender);
      if (serverResult.isMusicVideo || serverResult.hasSpeech === false || serverResult.segments.length > 0 || serverResult.hasMoreChunks) {
        setBoundedMapEntry(transcriptCache, cacheKey, serverResult, 180);
      }
      return serverResult;
    }

    // Fallback ONLY when server Gemini path returned null/empty (e.g. server unreachable)
    const ytId = opts.youtubeId && /^[A-Za-z0-9_-]{6,20}$/.test(opts.youtubeId.trim()) ? opts.youtubeId.trim() : '';
    const clientFallback = ytId
      ? await tryClientDirectYouTubeCaptions({
          youtubeId: ytId,
          targetLang: opts.targetLang,
          fallbackGender: serverResult?.detectedGender || hintGender,
          title: opts.title,
          description: opts.description,
          creatorName: opts.creatorName,
        }).catch(() => null)
      : null;

    if (clientFallback && (clientFallback.isMusicVideo || clientFallback.segments.length > 0)) {
      if (clientFallback.detectedSourceLang) setVideoDetectedSourceLang(cleanKey, clientFallback.detectedSourceLang);
      if (clientFallback.detectedGender) setDetectedVideoVoiceGender(cleanKey, clientFallback.detectedGender);
      setBoundedMapEntry(transcriptCache, cacheKey, clientFallback, 180);
      return clientFallback;
    }

    const emptyPayload: TranscriptPayload = {
      hasTimestampedCaptions: false,
      hasSpeech: serverResult?.hasSpeech ?? false,
      isMusicVideo: serverResult?.isMusicVideo,
      sourceLang: serverResult?.sourceLang || 'auto',
      spokenLanguage: serverResult?.spokenLanguage || 'other',
      detectedSourceLang: serverResult?.detectedSourceLang || detectVideoSourceLanguageHint(opts),
      detectedGender: serverResult?.detectedGender || hintGender,
      targetLang: opts.targetLang,
      hasMoreChunks: false,
      durationSec: serverResult?.durationSec,
      fetchedWindows: serverResult?.fetchedWindows || [[0, 999999]],
      segments: [],
    };
    return emptyPayload;
  })().finally(() => {
    transcriptInflight.delete(cacheKey);
  });

  transcriptInflight.set(cacheKey, task);
  return task;
}

/**
 * Pre-warms upcoming Short / Up-Next video captions, BGM stream, + first 3 Neural TTS MP3s in background.
 */
export function prefetchVideoDubbing(opts: {
  dubKey?: string | null;
  videoId?: string | null;
  youtubeId?: string | null;
  mediaUrl?: string | null;
  title?: string;
  description?: string;
  creatorName?: string;
}): void {
  const cleanKey = String(opts.dubKey || opts.youtubeId || opts.videoId || '').trim();
  if (!cleanKey) return;
  const sourceLang = getVideoDetectedSourceLang(cleanKey, {
    title: opts.title,
    description: opts.description,
    creatorName: opts.creatorName,
  });
  const targetLang = getVideoVoiceLanguage(cleanKey, sourceLang);
  if (targetLang === 'original') return;

  const fallbackGender = getVideoVoiceGender(cleanKey, {
    title: opts.title,
    description: opts.description,
    creatorName: opts.creatorName,
  });
  const manual = hasManualVideoVoiceGender(cleanKey);

  void fetchVideoTranscript({
    dubKey: cleanKey,
    videoId: opts.videoId,
    youtubeId: opts.youtubeId,
    mediaUrl: opts.mediaUrl,
    targetLang,
    title: opts.title,
    description: opts.description,
    creatorName: opts.creatorName,
  }).then((payload) => {
    if (!payload?.segments?.length) return;
    payload.segments.slice(0, 3).forEach((seg, idx) => {
      if (seg.translatedText) {
        const timing = computeSegmentTiming(seg, payload.segments[idx + 1], seg.translatedText);
        void prefetchTtsAudioUrl(
          seg.translatedText,
          targetLang,
          manual ? fallbackGender : seg.gender || fallbackGender,
          seg.ageGroup || 'adult',
          seg.voiceTone || 'medium',
          seg.speakerId ?? 0,
          seg.emotion || 'neutral',
          Boolean(seg.breathBefore),
          timing.ratePctHint
        );
      }
    });
  });
}

export interface UseVideoVoiceDubbingOptions {
  dubKey?: string | null;
  videoId?: string | null;
  youtubeId?: string | null;
  mediaUrl?: string | null;
  title?: string;
  description?: string;
  creatorName?: string;
  isPlaying: boolean;
  isMuted: boolean;
  currentTime?: number;
  nativeVideoEl?: HTMLVideoElement | null;
  onDuckVideoAudio?: (silenceOriginal: boolean, volumeLevel?: number) => void;
}

export interface UseVideoVoiceDubbingResult {
  language: VideoVoiceLanguage;
  setLanguage: (lang: VideoVoiceLanguage) => void;
  sourceLang: DetectedVideoSourceLang;
  gender: VideoVoiceGender;
  setGender: (gender: VideoVoiceGender) => void;
  silenceOriginalAudio: boolean;
  hardMuteOriginalVideo: boolean;
  duckVolume: number;
  activeSubtitle: string;
  isLoading: boolean;
  isSpeaking: boolean;
}

export function useVideoVoiceDubbing(
  options: UseVideoVoiceDubbingOptions
): UseVideoVoiceDubbingResult {
  const {
    dubKey,
    videoId,
    youtubeId,
    mediaUrl,
    title,
    description,
    creatorName,
    isPlaying,
    isMuted,
    currentTime = 0,
    nativeVideoEl,
    onDuckVideoAudio,
  } = options;

  const cleanKey = String(dubKey || youtubeId || videoId || '').trim();
  const effectiveMediaUrl =
    String(
      mediaUrl ||
        (nativeVideoEl ? nativeVideoEl.currentSrc || nativeVideoEl.getAttribute('src') || '' : '')
    ).trim() || undefined;
  const ownerId = useId();
  const sourceLang = useVideoDetectedSourceLang(cleanKey, { title, description, creatorName });
  const [language, setLanguage] = useVideoVoiceLanguage(cleanKey, sourceLang);
  const [gender, setGender] = useVideoVoiceGender(cleanKey, { title, description, creatorName });
  const [transcript, setTranscript] = useState<TranscriptPayload | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [activeSubtitle, setActiveSubtitle] = useState('');

  // Optional browser-CORS separated YouTube BGM audio element (lets YouTube get 0% voice + 100% BGM!)
  const ytBgmAudioRef = useRef<HTMLAudioElement | null>(null);
  const [ytBgmSeparatedActive, setYtBgmSeparatedActive] = useState(false);

  const isMusicVideoClip = Boolean(
    transcript?.isMusicVideo || isMusicOrSongOrRemixVideo({ title, description, creatorName })
  );
  const noCaptionsFound = Boolean(
    isMusicVideoClip ||
      (transcript &&
        transcript.targetLang === language &&
        !transcript.hasTimestampedCaptions &&
        transcript.segments.length === 0)
  );
  const spokenIso = String(transcript?.spokenLanguage || '').toLowerCase().split('-')[0];
  const isAlreadyTargetSpoken = Boolean(
    transcript?.targetLang === language && transcript?.hasTimestampedCaptions && spokenIso && spokenIso === language
  );
  const dubModeRequested = Boolean(
    cleanKey && language !== 'original' && !isMuted && !isMusicVideoClip && !noCaptionsFound && !isAlreadyTargetSpoken
  );
  const activeMediaEl: HTMLMediaElement | null = nativeVideoEl || (ytBgmSeparatedActive ? ytBgmAudioRef.current : null);
  const usingWebAudioCanceler = canUseNativeVocalCanceler(activeMediaEl);

  // When Web Audio separator is active, separated BGM plays continuously via Web Audio!
  // For YouTube without CORS separation, mute YouTube 100% during dialogue so original voice NEVER leaks underneath dubbing!
  const silenceOriginalAudio = Boolean(
    dubModeRequested &&
      ((usingWebAudioCanceler && ytBgmSeparatedActive && !nativeVideoEl) || (!usingWebAudioCanceler && isSpeaking))
  );
  const hardMuteOriginalVideo = false;
  const duckVolume = isMuted
    ? 0
    : !dubModeRequested
    ? 100
    : usingWebAudioCanceler
    ? 0
    : isSpeaking
    ? 0
    : 100;

  const transcriptRef = useRef<TranscriptPayload | null>(null);
  transcriptRef.current = transcript;
  const onSilenceRef = useRef(onDuckVideoAudio);
  onSilenceRef.current = onDuckVideoAudio;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;
  const genderRef = useRef(gender);
  genderRef.current = gender;
  const cleanKeyRef = useRef(cleanKey);
  cleanKeyRef.current = cleanKey;
  const effectiveMediaUrlRef = useRef(effectiveMediaUrl);
  effectiveMediaUrlRef.current = effectiveMediaUrl;
  const activeMediaElRef = useRef<HTMLMediaElement | null>(activeMediaEl);
  activeMediaElRef.current = activeMediaEl;
  const usingWebAudioRef = useRef<boolean>(usingWebAudioCanceler);
  usingWebAudioRef.current = usingWebAudioCanceler;
  const liveAcousticRef = useRef<LiveAcousticProfile | null>(null);
  const lastAudioStateKeyRef = useRef<string>('');

  const spokenIndicesRef = useRef<Set<number>>(new Set());
  const recentlySpokenPhrasesRef = useRef<Map<string, number>>(new Map());
  const lastRealPlayerTimeRef = useRef(0);
  const lastTrackedTimeRef = useRef(0);
  const busySpeakingRef = useRef(false);
  const busyUntilMsRef = useRef(0);
  const localClockAnchorRef = useRef<{ baseTime: number; startedAt: number }>({
    baseTime: 0,
    startedAt: 0,
  });

  useEffect(() => {
    const safeCur = Number.isFinite(currentTime) ? currentTime : 0;
    // Detect genuine backward seek from YouTube/native player (NEVER trigger on initial startup clock alignment!)
    if (lastRealPlayerTimeRef.current > 2.5 && safeCur > 0.05 && lastRealPlayerTimeRef.current - safeCur > 3.5) {
      const segs = transcriptRef.current?.segments || [];
      for (const idx of Array.from(spokenIndicesRef.current)) {
        const s = segs[idx];
        if (!s || s.startSec > safeCur + 0.5) {
          spokenIndicesRef.current.delete(idx);
        }
      }
      recentlySpokenPhrasesRef.current.clear();
    }
    if (safeCur > 0.05) {
      lastRealPlayerTimeRef.current = safeCur;
    }
    localClockAnchorRef.current = {
      baseTime: safeCur,
      startedAt: performance.now(),
    };
  }, [currentTime, cleanKey, isPlaying]);

  // Reset per-video/language playback tracking cleanly
  useEffect(() => {
    spokenIndicesRef.current.clear();
    recentlySpokenPhrasesRef.current.clear();
    lastRealPlayerTimeRef.current = 0;
    lastTrackedTimeRef.current = 0;
    busySpeakingRef.current = false;
    busyUntilMsRef.current = 0;
    lastAudioStateKeyRef.current = '';
    liveAcousticRef.current = null;
    setActiveSubtitle('');
    setIsSpeaking(false);
    stopDubbingForOwner(ownerId);
  }, [cleanKey, language, ownerId]);

  // Keep video screen clean if captions are unavailable on a silent/music clip (never show error banners)
  useEffect(() => {
    if (noCaptionsFound) {
      setActiveSubtitle('');
    }
  }, [noCaptionsFound]);

  // Optional: If YouTube is playing in dub mode, attempt CORS audio stream separation so YouTube keeps 100% BGM with 0% speech leak
  useEffect(() => {
    setYtBgmSeparatedActive(false);
    const unloadBgmAudio = () => {
      const el = ytBgmAudioRef.current;
      if (!el) return;
      el.oncanplay = null;
      el.onerror = null;
      el.pause();
      if (el.getAttribute('src')) {
        el.removeAttribute('src');
        el.load();
      }
    };

    if (nativeVideoEl || !youtubeId || !dubModeRequested || !isPlaying) {
      unloadBgmAudio();
      return;
    }

    let cancelled = false;
    void fetchBrowserYoutubeAudioStream(youtubeId).then((streamUrl) => {
      if (cancelled || !streamUrl) return;
      if (!ytBgmAudioRef.current) {
        const el = new Audio();
        el.crossOrigin = 'anonymous';
        el.preload = 'metadata';
        ytBgmAudioRef.current = el;
      }
      const el = ytBgmAudioRef.current;
      el.src = streamUrl;
      el.currentTime = currentTimeRef.current || 0;
      el.oncanplay = () => {
        if (cancelled) return;
        setYtBgmSeparatedActive(true);
        if (isPlayingRef.current && !isMutedRef.current) {
          el.play().catch(() => {
            setYtBgmSeparatedActive(false);
          });
        }
      };
      el.onerror = () => {
        if (!cancelled) setYtBgmSeparatedActive(false);
      };
    });

    return () => {
      cancelled = true;
      unloadBgmAudio();
    };
  }, [nativeVideoEl, youtubeId, dubModeRequested, isPlaying]);

  // Sync optional separated YouTube BGM audio clock cleanly to YouTube player time
  useEffect(() => {
    if (!ytBgmSeparatedActive || !ytBgmAudioRef.current) return;
    const el = ytBgmAudioRef.current;
    if (isPlaying && !isMuted) {
      if (el.paused) el.play().catch(() => {});
      if (Math.abs(el.currentTime - currentTime) > 0.25) {
        try {
          el.currentTime = currentTime;
        } catch {
          // ignore
        }
      }
    } else {
      el.pause();
    }
  }, [ytBgmSeparatedActive, isPlaying, isMuted, currentTime]);

  // Precision lip-sync + multi-speaker + emotion/breath + rolling 1-hour+ chunk fetcher
  // NOTE: Require transcript.targetLang === language so switching bn <-> hi never runs stale previous-language segments!
  const readyTranscriptKey =
    transcript &&
    transcript.targetLang === language &&
    !transcript.isMusicVideo &&
    transcript.hasTimestampedCaptions &&
    transcript.segments.length > 0 &&
    !isAlreadyTargetSpoken
      ? `v12:${cleanKey}:${language}`
      : '';

  // Attach/switch Web Audio vocal canceler on active media element ONLY when dubbing captions are genuinely ready
  useEffect(() => {
    const active = Boolean(dubModeRequested && isPlaying && readyTranscriptKey);
    const attached = setNativeVocalCancelerMode(activeMediaEl, active, isMuted);

    if (attached && activeMediaEl) {
      activeMediaEl.muted = isMuted;
      activeMediaEl.volume = 1;
    }

    if (!active) {
      busySpeakingRef.current = false;
      busyUntilMsRef.current = 0;
      setIsSpeaking(false);
      if (!noCaptionsFound) setActiveSubtitle('');
      stopDubbingForOwner(ownerId);
    }

    return () => {
      if (!active) return;
      stopDubbingForOwner(ownerId);
      setNativeVocalCancelerMode(activeMediaEl, false, isMutedRef.current);
      onSilenceRef.current?.(isMutedRef.current, isMutedRef.current ? 0 : 100);
    };
  }, [activeMediaEl, dubModeRequested, isPlaying, readyTranscriptKey, isMuted, ownerId, noCaptionsFound]);

  // Adjust volume/ducking smoothly without tearing down Web Audio nodes when transcript finishes loading
  useEffect(() => {
    const active = Boolean(dubModeRequested && isPlaying && readyTranscriptKey);
    if (ytBgmSeparatedActive && !nativeVideoEl && active) {
      onSilenceRef.current?.(true, 0);
    } else if (nativeVideoEl) {
      onSilenceRef.current?.(isMuted, isMuted ? 0 : 100);
    } else if (isMuted) {
      onSilenceRef.current?.(true, 0);
    } else {
      if (active && busySpeakingRef.current) {
        onSilenceRef.current?.(true, 0);
      } else {
        onSilenceRef.current?.(false, 100);
      }
    }
  }, [nativeVideoEl, ytBgmSeparatedActive, dubModeRequested, isPlaying, readyTranscriptKey, isMuted, isLoading, Boolean(transcript)]);

  // Live F0 pitch & speaker classifier ONLY when active dubbing with captions is running
  useEffect(() => {
    if (!activeMediaEl || !dubModeRequested || !isPlaying || !readyTranscriptKey) return;
    const id = window.setInterval(() => {
      const sampled = sampleNativeAcousticState(activeMediaEl);
      if (sampled) {
        liveAcousticRef.current = sampled;
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [activeMediaEl, dubModeRequested, isPlaying, readyTranscriptKey]);

  // ZERO-DELAY STARTUP: Immediately clear stale language transcript, check sync cache, and pre-warm first 4 Neural MP3s!
  useEffect(() => {
    if (!cleanKey || language === 'original') {
      setTranscript(null);
      setIsLoading(false);
      return;
    }

    const syncKey = `v12:${cleanKey}:${language}`;
    const syncCached = transcriptCache.get(syncKey);
    if (syncCached) {
      setTranscript(syncCached);
      setIsLoading(false);
    } else {
      setTranscript(null);
      setIsLoading(true);
    }

    let cancelled = false;
    void fetchVideoTranscript({
      dubKey: cleanKey,
      videoId,
      youtubeId,
      mediaUrl: effectiveMediaUrl,
      targetLang: language,
      title,
      description,
      creatorName,
    }).then((payload) => {
      if (cancelled) return;
      setIsLoading(false);
      setTranscript(payload);
      if (payload?.segments?.length) {
        const spokenCode = String(payload.spokenLanguage || '').toLowerCase().split('-')[0];
        if (spokenCode && spokenCode === language) return;
        const userManual = hasManualVideoVoiceGender(cleanKey);
        payload.segments.slice(0, 4).forEach((seg, idx) => {
          if (seg.translatedText) {
            const timing = computeSegmentTiming(seg, payload.segments[idx + 1], seg.translatedText);
            void prefetchTtsAudioUrl(
              seg.translatedText,
              language,
              userManual ? genderRef.current : seg.gender || genderRef.current,
              seg.ageGroup || 'adult',
              seg.voiceTone || 'medium',
              seg.speakerId ?? 0,
              seg.emotion || 'neutral',
              Boolean(seg.breathBefore),
              timing.ratePctHint
            );
          }
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [cleanKey, videoId, youtubeId, effectiveMediaUrl, language, title, description, creatorName]);

  useEffect(() => {
    const initialTranscript = transcriptRef.current;
    if (
      !cleanKey ||
      language === 'original' ||
      !isPlaying ||
      isMuted ||
      !readyTranscriptKey ||
      !initialTranscript?.segments?.length ||
      isAlreadyTargetSpoken
    ) {
      return;
    }

    const cacheKey = `v12:${cleanKey}:${language}`;
    let cancelled = false;
    let nextLookaheadTimer: number | null = null;

    const resolveSpeakerVoice = (seg: TranscriptSegment) => {
      const manual = hasManualVideoVoiceGender(cleanKeyRef.current);
      const live = liveAcousticRef.current;
      const trustSegGender = Boolean(seg.audioVerifiedGender);
      // Use real Gemini audio diarization if present; otherwise let live F0 pitch override caption text guesses!
      const g: VideoVoiceGender = manual
        ? genderRef.current
        : trustSegGender
        ? seg.gender || live?.gender || genderRef.current
        : live?.gender || seg.gender || genderRef.current;
      const age: VideoVoiceAgeGroup = trustSegGender
        ? seg.ageGroup || 'adult'
        : live?.ageGroup || seg.ageGroup || 'adult';
      const tone: VideoVoiceTone = trustSegGender
        ? seg.voiceTone || 'medium'
        : live?.voiceTone || seg.voiceTone || 'medium';
      const spId: number = trustSegGender ? seg.speakerId ?? 0 : live?.speakerId ?? seg.speakerId ?? 0;
      const emotion: VideoVoiceEmotion = seg.emotion || 'neutral';
      const breathBefore = Boolean(seg.breathBefore);
      return { g, age, tone, spId, emotion, breathBefore };
    };

    const pushYtAudioGate = (silence: boolean, vol: number) => {
      if (isMutedRef.current) return;
      if (usingWebAudioRef.current) return;
      const safeSilence = Boolean(silence);
      const safeVol = safeSilence ? 0 : Math.max(0, Math.min(100, Math.round(vol)));
      const key = `${safeSilence ? 1 : 0}:${safeVol}`;
      if (lastAudioStateKeyRef.current === key) return;
      lastAudioStateKeyRef.current = key;
      onSilenceRef.current?.(safeSilence, safeVol);
    };

    const ensureWindowTranslated = (segs: TranscriptSegment[], aroundIdx: number) => {
      const windowStart = Math.max(0, aroundIdx);
      const lookaheadEnd = Math.min(segs.length, windowStart + 25);
      let firstUntranslated = -1;
      for (let i = windowStart; i < lookaheadEnd; i++) {
        const t = segs[i]?.translatedText;
        if (!t || !isTranslatedForTarget(t, language)) {
          firstUntranslated = i;
          break;
        }
      }
      if (firstUntranslated === -1) return;

      const batchKey = `${cacheKey}:${Math.floor(firstUntranslated / 20)}`;
      if (windowTranslateInflight.has(batchKey)) return;
      windowTranslateInflight.add(batchKey);

      void translateSegmentRange(segs, firstUntranslated, 25, language)
        .then((nextSegs) => {
          if (cancelled) return;
          const base = transcriptRef.current || initialTranscript;
          const nextPayload: TranscriptPayload = {
            ...base,
            segments: nextSegs,
          };
          transcriptRef.current = nextPayload;
          transcriptCache.set(cacheKey, nextPayload);
          nextSegs.slice(firstUntranslated, firstUntranslated + 4).forEach((s, offsetIdx) => {
            if (s.translatedText && isTranslatedForTarget(s.translatedText, language)) {
              const v = resolveSpeakerVoice(s);
              const t = computeSegmentTiming(s, nextSegs[firstUntranslated + offsetIdx + 1], s.translatedText);
              void prefetchTtsAudioUrl(s.translatedText, language, v.g, v.age, v.tone, v.spId, v.emotion, v.breathBefore, t.ratePctHint);
            }
          });
        })
        .finally(() => {
          windowTranslateInflight.delete(batchKey);
        });
    };

    const maybeFetchNextChunk = (estimatedSec: number) => {
      const currentPayload = transcriptRef.current;
      if (!currentPayload) return;
      const nextStart = findNextUnfetchedWindowStart(estimatedSec, currentPayload);
      if (nextStart === null) return;

      // Dense 24s rolling windows prevent Gemini summarization gaps
      const endWin = nextStart + 24;
      const chunkKey = `${cacheKey}:chunk:${nextStart}`;
      if (chunkFetchInflight.has(chunkKey)) return;

      const speakerHint = buildSpeakerHintClient(currentPayload.segments);
      const job = (async () => {
        if (!isMotherlandServerAvailable()) return false;
        for (let attempt = 0; attempt < 2; attempt++) {
          if (cancelled) return false;
          try {
            const res = await fetch('/api/video/transcript-chunk', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: AbortSignal.timeout(22000),
              body: JSON.stringify({
                videoId: videoId || cleanKey,
                youtubeId: youtubeId || undefined,
                mediaUrl: effectiveMediaUrlRef.current || undefined,
                targetLang: language,
                startSec: nextStart,
                endSec: endWin,
                speakerHint: speakerHint || undefined,
                durationSec: currentPayload.durationSec,
              }),
            });
            if (!res.ok) {
              if (attempt === 0) await new Promise((r) => window.setTimeout(r, 450));
              continue;
            }
            const chunkData = (await res.json()) as {
              chunkStartSec?: number;
              chunkEndSec?: number;
              chunkFailed?: boolean;
              hasMoreChunks?: boolean;
              isMusicVideo?: boolean;
              durationSec?: number;
              segments?: TranscriptSegment[];
            };
            if (cancelled) return false;
            if (chunkData?.isMusicVideo) {
              const musicCleared: TranscriptPayload = {
                ...(transcriptRef.current || currentPayload),
                isMusicVideo: true,
                hasMoreChunks: false,
                segments: [],
              };
              transcriptRef.current = musicCleared;
              transcriptCache.set(cacheKey, musicCleared);
              return false;
            }
            if (chunkData?.chunkFailed) {
              if (attempt === 0) {
                await new Promise((r) => window.setTimeout(r, 500));
                continue;
              }
              return false;
            }

            let incoming = Array.isArray(chunkData?.segments) ? chunkData.segments : [];
            if (incoming.length > 0) {
              incoming = await translateSegmentRange(incoming, 0, incoming.length, language);
            }
            if (cancelled) return false;

            const latestBase = transcriptRef.current || currentPayload;
            const mergedPayload = mergeChunkSegmentsIntoPayload(
              latestBase,
              incoming,
              chunkData?.chunkStartSec ?? nextStart,
              chunkData?.chunkEndSec ?? endWin,
              Boolean(chunkData?.hasMoreChunks),
              chunkData?.durationSec
            );
            transcriptRef.current = mergedPayload;
            transcriptCache.set(cacheKey, mergedPayload);

            // Pre-warm first 3 phrases of newly arrived chunk immediately
            incoming.slice(0, 3).forEach((s, idx) => {
              if (s.translatedText && isTranslatedForTarget(s.translatedText, language)) {
                const v = resolveSpeakerVoice(s);
                const t = computeSegmentTiming(s, incoming[idx + 1], s.translatedText);
                void prefetchTtsAudioUrl(s.translatedText, language, v.g, v.age, v.tone, v.spId, v.emotion, v.breathBefore, t.ratePctHint);
              }
            });
            return true;
          } catch {
            if (attempt === 0) await new Promise((r) => window.setTimeout(r, 450));
          }
        }
        return false;
      })().finally(() => {
        chunkFetchInflight.delete(chunkKey);
      });

      chunkFetchInflight.set(chunkKey, job);
    };

    // Proactive full-video background translator so segments 25..N are ALWAYS pre-translated before playback reaches them!
    void (async () => {
      const total = initialTranscript.segments.length;
      for (let cursor = 0; cursor < total && !cancelled; cursor += 25) {
        const currentSegs = transcriptRef.current?.segments || initialTranscript.segments;
        const needsBatch = currentSegs
          .slice(cursor, cursor + 25)
          .some((s) => !s.translatedText || !isTranslatedForTarget(s.translatedText, language));
        if (!needsBatch) continue;
        const nextSegs = await translateSegmentRange(currentSegs, cursor, 25, language);
        if (cancelled) break;
        const base = transcriptRef.current || initialTranscript;
        const nextPayload: TranscriptPayload = { ...base, segments: nextSegs };
        transcriptRef.current = nextPayload;
        transcriptCache.set(cacheKey, nextPayload);
        await new Promise((r) => window.setTimeout(r, 90));
      }
    })();

    const getEstimatedPlaybackSec = (): number => {
      if (!isPlayingRef.current) return localClockAnchorRef.current.baseTime;
      const elapsedSinceAnchor = (performance.now() - localClockAnchorRef.current.startedAt) / 1000;
      const base = currentTimeRef.current > 0 ? localClockAnchorRef.current.baseTime : 0;
      return base + Math.max(0, elapsedSinceAnchor);
    };

    const tickSync = () => {
      if (cancelled || !isPlayingRef.current || isMutedRef.current) return;
      const estimatedTime = getEstimatedPlaybackSec();
      lastTrackedTimeRef.current = estimatedTime;

      // Rolling continuation & forward-seek chunk fetcher for long videos (1 hour+)
      maybeFetchNextChunk(estimatedTime);

      const segments = transcriptRef.current?.segments || initialTranscript.segments;
      if (!segments.length) return;

      let targetIdx = -1;
      let nextUpcomingIdx = -1;
      for (let i = 0; i < segments.length; i++) {
        const s = segments[i];
        if (s.startSec > estimatedTime + 0.10 && nextUpcomingIdx === -1) {
          nextUpcomingIdx = i;
        }
        if (estimatedTime + 0.14 >= s.startSec && estimatedTime <= s.endSec + 0.16) {
          targetIdx = i;
        }
      }

      // Only snap to phrase 0 at t=0 when dialogue truly begins immediately (<=0.4s); let intro remixes/BGM play first!
      if (targetIdx === -1 && estimatedTime <= 0.45 && segments[0] && segments[0].startSec <= 0.40) {
        targetIdx = 0;
      }

      const nextCue = nextUpcomingIdx !== -1 ? segments[nextUpcomingIdx] : null;
      const timeUntilNext = nextCue ? nextCue.startSec - estimatedTime : 999;
      const speechActiveNow = busySpeakingRef.current || targetIdx !== -1 || (nextCue !== null && timeUntilNext < 0.35);
      setNativeVocalSpeaking(activeMediaElRef.current, speechActiveNow);

      if (!busySpeakingRef.current) {
        if (speechActiveNow) {
          // Completely silence YouTube original speech so zero foreign voice leaks underneath dubbing!
          pushYtAudioGate(true, 0);
        } else if (timeUntilNext >= 1.0) {
          // Intro remix, background music, and meme gaps play clearly at full strength!
          pushYtAudioGate(false, 96);
        } else {
          pushYtAudioGate(false, 62);
        }
      }

      if (targetIdx === -1) {
        if (nextUpcomingIdx !== -1 && nextLookaheadTimer === null) {
          const waitMs = Math.max(8, (segments[nextUpcomingIdx].startSec - estimatedTime - 0.10) * 1000);
          if (waitMs <= 2000) {
            nextLookaheadTimer = window.setTimeout(() => {
              nextLookaheadTimer = null;
              if (!cancelled) tickSync();
            }, waitMs);
          }
        }
        return;
      }

      ensureWindowTranslated(segments, targetIdx);

      if (spokenIndicesRef.current.has(targetIdx)) return;
      if (busySpeakingRef.current && performance.now() < busyUntilMsRef.current) return;

      const seg = segments[targetIdx];
      // Strictly speak valid target-language text ONLY — never speak music/SFX tags or failure banners!
      const candidatePhrase =
        seg.translatedText && isTranslatedForTarget(seg.translatedText, language)
          ? seg.translatedText
          : isTranslatedForTarget(seg.originalText, language)
          ? seg.originalText
          : '';
      const phraseToSpeak = sanitizeDubSpeechTextClient(candidatePhrase);
      if (!phraseToSpeak) {
        spokenIndicesRef.current.add(targetIdx);
        return;
      }

      // Phrase-level anti-repeat guard: never speak the identical phrase twice within 10s
      const normSpeakKey = normalizeDedupeKeyClient(phraseToSpeak);
      const nowMs = performance.now();
      const prevSpokenAt = normSpeakKey ? recentlySpokenPhrasesRef.current.get(normSpeakKey) : undefined;
      if (prevSpokenAt !== undefined && nowMs - prevSpokenAt < 10000) {
        spokenIndicesRef.current.add(targetIdx);
        return;
      }

      const voice = resolveSpeakerVoice(seg);
      spokenIndicesRef.current.add(targetIdx);
      busySpeakingRef.current = true;
      busyUntilMsRef.current = performance.now() + 9000;
      setNativeVocalSpeaking(activeMediaElRef.current, true);
      pushYtAudioGate(true, 0);

      const nextSeg = segments[targetIdx + 1];
      const { targetWindowSec, ratePctHint } = computeSegmentTiming(seg, nextSeg, phraseToSpeak);

      for (let k = 1; k <= 4; k++) {
        const upcoming = segments[targetIdx + k];
        if (upcoming?.translatedText && isTranslatedForTarget(upcoming.translatedText, language)) {
          const upV = resolveSpeakerVoice(upcoming);
          const upT = computeSegmentTiming(upcoming, segments[targetIdx + k + 1], upcoming.translatedText);
          void prefetchTtsAudioUrl(upcoming.translatedText, language, upV.g, upV.age, upV.tone, upV.spId, upV.emotion, upV.breathBefore, upT.ratePctHint);
        }
      }

      let startedThisPhrase = false;
      void playDubbedPhrase({
        ownerId,
        text: phraseToSpeak,
        lang: language,
        gender: voice.g,
        ageGroup: voice.age,
        voiceTone: voice.tone,
        speakerId: voice.spId,
        emotion: voice.emotion,
        breathBefore: voice.breathBefore,
        ratePctHint,
        targetWindowSec,
        speakerWordsPerSec: seg.wordsPerSec,
        segStartSec: seg.startSec,
        segEndSec: seg.endSec,
        getLiveTime: getEstimatedPlaybackSec,
        onStart: () => {
          if (cancelled) return;
          startedThisPhrase = true;
          if (normSpeakKey) {
            recentlySpokenPhrasesRef.current.set(normSpeakKey, performance.now());
            if (recentlySpokenPhrasesRef.current.size > 40) {
              for (const [k, ts] of recentlySpokenPhrasesRef.current.entries()) {
                if (performance.now() - ts > 15000) recentlySpokenPhrasesRef.current.delete(k);
              }
            }
          }
          setActiveSubtitle(phraseToSpeak);
          setIsSpeaking(true);
          setNativeVocalSpeaking(activeMediaElRef.current, true);
          pushYtAudioGate(true, 0);
        },
        onFinish: (didPlay) => {
          busySpeakingRef.current = false;
          busyUntilMsRef.current = 0;
          if (!didPlay && !startedThisPhrase && !audioGestureUnlocked) {
            // Allow retrying this cue cleanly once browser audio unlocks via tap!
            spokenIndicesRef.current.delete(targetIdx);
          }
          if (!cancelled) {
            setIsSpeaking(false);
            const curT = getEstimatedPlaybackSec();
            const curSegs = transcriptRef.current?.segments || segments;
            const gapSec = curSegs[targetIdx + 1] ? curSegs[targetIdx + 1].startSec - curT : 99;
            if (gapSec < 0.40) {
              setNativeVocalSpeaking(activeMediaElRef.current, true);
              pushYtAudioGate(true, 0);
            } else {
              setNativeVocalSpeaking(activeMediaElRef.current, false);
              pushYtAudioGate(false, gapSec >= 1.0 ? 96 : 62);
            }
            window.setTimeout(() => {
              if (!cancelled) tickSync();
            }, 0);
          } else {
            setNativeVocalSpeaking(activeMediaElRef.current, false);
          }
        },
      });
    };

    const onAudioUnlocked = () => {
      if (!cancelled && !busySpeakingRef.current) {
        tickSync();
      }
    };
    window.addEventListener('motherland:audio-unlocked', onAudioUnlocked);

    tickSync();
    const timer = window.setInterval(tickSync, 25);

    return () => {
      cancelled = true;
      window.removeEventListener('motherland:audio-unlocked', onAudioUnlocked);
      window.clearInterval(timer);
      if (nextLookaheadTimer !== null) {
        window.clearTimeout(nextLookaheadTimer);
      }
      setNativeVocalCancelerMode(activeMediaElRef.current, Boolean(dubModeRequested && isPlayingRef.current), isMutedRef.current);
      setNativeVocalSpeaking(activeMediaElRef.current, false);
      stopDubbingForOwner(ownerId);
    };
  }, [cleanKey, videoId, youtubeId, language, isPlaying, isMuted, readyTranscriptKey, isAlreadyTargetSpoken, ownerId]);

  return {
    language,
    setLanguage,
    sourceLang,
    gender,
    setGender,
    silenceOriginalAudio,
    hardMuteOriginalVideo,
    duckVolume,
    activeSubtitle,
    isLoading,
    isSpeaking,
  };
}
