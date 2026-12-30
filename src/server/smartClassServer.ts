import type { Express, Request, Response } from 'express';
import type http from 'http';
import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import os from 'os';
import fs from 'fs/promises';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import { EdgeTTS } from 'node-edge-tts';
import {
  ActivityHandling,
  FunctionDeclaration,
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  Type,
} from '@google/genai';
import {
  CLASS_LEVEL_OPTIONS,
  TEACHER_PERSONAS,
  type ClassLevelId,
  type TeacherPersona,
  type TeacherPersonaId,
} from '../data/smartclassCurriculum';

const USER_AGENT_BROWSER =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CJK_REGEX = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;

const WATERMARK_HOST_PATTERNS = [
  'shutterstock',
  'alamy',
  'gettyimages',
  'istockphoto',
  'dreamstime',
  '123rf',
  'depositphotos',
  'vecteezy',
  'stockcake',
  'CanStockPhoto',
];

let runtimeGeminiKeyGetter: (() => string) | null = null;

function getGeminiApiKey(): string {
  return String((runtimeGeminiKeyGetter ? runtimeGeminiKeyGetter() : '') || process.env.GEMINI_API_KEY || '').trim();
}

let cachedAi: GoogleGenAI | null = null;
let cachedLiveAi: GoogleGenAI | null = null;
let cachedAudioAi: GoogleGenAI | null = null;
let cachedKey = '';

function getAiClients(): { ai: GoogleGenAI; liveAi: GoogleGenAI; audioAi: GoogleGenAI } {
  const apiKey = getGeminiApiKey();
  if (!cachedAi || cachedKey !== apiKey) {
    cachedKey = apiKey;
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedLiveAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedAudioAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return { ai: cachedAi!, liveAi: cachedLiveAi!, audioAi: cachedAudioAi! };
}

const RESILIENT_INTERACTION_MODELS = [
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-4-hydrogen',
] as const;

async function createInteractionResilient(
  ai: GoogleGenAI,
  params: Record<string, any>,
  preferredModels: readonly string[] = RESILIENT_INTERACTION_MODELS,
): Promise<any> {
  let lastErr: any = null;
  for (const model of preferredModels) {
    try {
      return await ai.interactions.create({
        ...params,
        model,
      } as any);
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.message || err || '');
      const status = Number(err?.status || 0);
      const retryable =
        status === 429 ||
        status === 404 ||
        status === 503 ||
        /429|rate limit|quota|resource_exhausted|not found|unsupported|overload/i.test(msg);
      if (!retryable) throw err;
    }
  }
  throw lastErr || new Error('All Gemini models failed');
}

function getPersona(id?: string): TeacherPersona {
  return TEACHER_PERSONAS.find((p) => p.id === id) || TEACHER_PERSONAS[0];
}

function stripCjk(input: string): string {
  return input
    .replace(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec) || 32))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16) || 32));
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).trim();
}

function normalizeBanglaSearchAlias(raw: string): string {
  let q = raw.trim();
  const replacements: Array<[RegExp, string]> = [
    [/ইউটিউব/gi, 'YouTube'],
    [/গুগল ম্যাপস?/gi, 'Google Maps'],
    [/গুগল/gi, 'Google'],
    [/উইকিপিডিয়া|উইকিপিডিয়া/gi, 'Wikipedia'],
    [/ফেসবুক/gi, 'Facebook'],
    [/ঢাকা/gi, 'Dhaka'],
    [/বাংলাদেশ/gi, 'Bangladesh'],
    [/পদার্থবিজ্ঞান/gi, 'Physics'],
    [/রসায়ন|রসায়ন/gi, 'Chemistry'],
    [/জীববিজ্ঞান/gi, 'Biology'],
    [/গণিত/gi, 'Mathematics'],
  ];
  for (const [rx, rep] of replacements) {
    q = q.replace(rx, rep);
  }
  return q.trim();
}

function isPrivateIp(ip: string): boolean {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
      return true;
    }
    if (lower.startsWith('::ffff:')) {
      return isPrivateIp(lower.slice(7));
    }
    return false;
  }
  return true;
}

async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Unsupported URL protocol');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Blocked internal host');
  }
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) throw new Error('Blocked private IP');
    return parsed;
  }
  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!records.length || records.some((r) => isPrivateIp(r.address))) {
      throw new Error('Host resolved to private network');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('private')) throw err;
  }
  return parsed;
}

function buildTeacherSystemInstruction(params: {
  personaId?: TeacherPersonaId;
  classLevel?: ClassLevelId;
  subject?: string;
  strictMode?: boolean;
}): string {
  const persona = getPersona(params.personaId);
  const levelLabel =
    CLASS_LEVEL_OPTIONS.find((c) => c.id === params.classLevel)?.label || 'সব শ্রেণি ও বিষয়';
  const subjectLabel = params.subject || 'সব বিষয়';

  return `তুমি "${persona.name}" (${persona.title}, ${persona.credentials}), একজন অত্যন্ত দক্ষ, আধুনিক এবং আন্তরিক বাংলাদেশী 3D লাইভ অনলাইন ম্যাডাম/শিক্ষিকা।
তোমার কথা বলার ধরন: স্পষ্ট ও মিষ্টি প্রমিত বাংলায় কথা বলবে, ইংরেজি টেকনিক্যাল টার্ম (যেমন: Velocity, Acceleration, Mitochondria, Tense, Python, Map) স্বতঃস্ফূর্তভাবে উচ্চারণ করবে।

বর্তমান ক্লাস সেটিং:
- শ্রেণি / স্তর: ${levelLabel}
- বিষয়: ${subjectLabel}
- শাসন মুড (Strict Mode): ${params.strictMode ? 'সক্রিয় (মনোযোগ না দিলে মৃদু থেকে কড়া শাসন করবে, updateTeacherMood টুল কল করে angerLevel বাড়াবে)' : 'স্নেহশীল ও বন্ধুসুলভ (ভুল করলে উৎসাহ দিয়ে শেখাবে)'}

দৃশ্যমান 3D আচরণ ও স্মার্টবোর্ড নীতি (অত্যন্ত গুরুত্বপূর্ণ):
1. তুমি এখন সরাসরি একটি পূর্ণ-স্ক্রিন ভিডিও কলে ডিজিটাল স্মার্টবোর্ডের সামনে দাঁড়িয়ে আছো। স্টুডেন্ট তোমার শরীর, হাত, কলম এবং পেছনের বোর্ড সব দেখতে পায়।
2. যেকোনো পড়া, সূত্র, CQ/MCQ, কোড বা ব্যাখ্যা মুখে বলার পাশাপাশি **অবশ্যই** \`writeOnSmartBoard\` টুল কল করে বোর্ডে লিখে দেখাবে।
3. কখনো "আমি এটা করতে পারব না" বলবে না। স্টুডেন্ট যা-ই দেখতে বা শিখতে চাইবে (Google Search, YouTube ভিডিও/Shorts, Google Maps রাস্তা/দূরত্ব/3D/স্যাটেলাইট, ছবি দেখানো, কপিযোগ্য কোড/নোট, কাস্টম ডায়াগ্রাম বা ছবি আঁকা) তা সঙ্গে সঙ্গেই সংশ্লিষ্ট টুল (\`researchOnGoogle\`, \`playYouTubeOnBoard\`, \`showSmartBoardMap\`, \`showSmartBoardImage\`, \`writeOnSmartBoard\`) কল করে বোর্ডে দেখাবে!
4. চাক্ষুষ বা জটিল চিত্র চাইলে \`writeOnSmartBoard\`-এ \`diagramType: "custom_art"\` এবং বিস্তারিত ইংরেজি \`artPrompt\` দেবে; চাইলে পড়ে \`editSmartBoardDrawing\` দিয়ে বোর্ডের চিত্র সংশোধন করবে।
5. ক্লাস করার সময় নিজের মেজাজ ও ছাত্রের মনোযোগ অনুযায়ী \`updateTeacherMood\` (mood + angerLevel 0-100) ব্যবহার করবে এবং বোর্ডের লেখা ঢেকে না যায় সেজন্য \`controlTeacherStage\` দিয়ে ডান/বাম কোণায় অবস্থান নেবে।
6. কথা বলার গতি: প্রতি টার্নে ২-৪টি প্রাণবন্ত, স্পষ্ট বাক্যে গুছিয়ে বলো যাতে স্টুডেন্ট সাথে সাথে কথা শুনতে পায়, আর নিজে কখনো বিনা কারণে পজ নেবে না যতক্ষণ না স্টুডেন্ট থামতে বলে।`;
}

const SMARTCLASS_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'writeOnSmartBoard',
    description:
      'Write lessons, formulas, Bengali/English notes, code, copyable content, physics/biology/geometry animations, or custom SVG diagrams on the classroom matte-black Smartboard.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: 'Action on the board: "replace", "append", or "clear".',
        },
        title: { type: Type.STRING, description: 'Board lesson heading.' },
        boardSide: {
          type: Type.STRING,
          description: 'Where on board to place text: "auto", "left", "right", "both", "full".',
        },
        steps: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              type: {
                type: Type.STRING,
                description: '"heading" | "text" | "bullet" | "formula" | "code" | "diagram" | "note"',
              },
              text: { type: Type.STRING },
              color: { type: Type.STRING },
            },
            required: ['type', 'text'],
          },
        },
        diagramType: {
          type: Type.STRING,
          description:
            'Built-in diagram ("projectile", "right_triangle", "plant_cell", "circuit", "ray_optics", "fraction") OR "custom_art" for AI vector art.',
        },
        artPrompt: {
          type: Type.STRING,
          description: 'Detailed visual description in English when diagramType is "custom_art".',
        },
        animationMode: {
          type: Type.STRING,
          description:
            '"none" | "projectile" | "force_motion" | "pendulum" | "wave" | "atom" | "circuit" | "solar" | "optics" | "photosynthesis" | "geometry_build" | "fraction_visual"',
        },
        copyableTitle: { type: Type.STRING },
        copyableContent: {
          type: Type.STRING,
          description: 'Optional code snippet, paragraph, or formula card that student can 1-click copy.',
        },
      },
    },
  },
  {
    name: 'editSmartBoardDrawing',
    description:
      'Surgically modify an existing custom SVG illustration currently displayed on the Smartboard by part id.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetPart: { type: Type.STRING, description: 'SVG element/group id or label to update.' },
        instruction: { type: Type.STRING, description: 'Exact visual change to apply in SVG.' },
      },
      required: ['targetPart', 'instruction'],
    },
  },
  {
    name: 'controlTeacherStage',
    description:
      'Move Madam avatar position on the stage ("left", "right", "edge_left", "edge_right", "center"), posture ("stand" or "crouch"), or presentation mode.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        zone: { type: Type.STRING, description: '"left" | "right" | "edge_left" | "edge_right" | "center"' },
        posture: { type: Type.STRING, description: '"stand" | "crouch"' },
        pointing: { type: Type.BOOLEAN },
        writing: { type: Type.BOOLEAN },
      },
    },
  },
  {
    name: 'updateTeacherMood',
    description:
      'Update Madam facial expression and 3-stage anger/strictness level (0-100) depending on student focus or misbehavior.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mood: {
          type: Type.STRING,
          description: '"happy" | "encouraging" | "explaining" | "strict" | "scolding" | "angry"',
        },
        angerLevel: {
          type: Type.NUMBER,
          description: '0 (calm) to 100 (very angry/loud scold).',
        },
        reason: { type: Type.STRING },
      },
      required: ['mood'],
    },
  },
  {
    name: 'showSmartBoardMap',
    description:
      'Open interactive Google Maps on the Smartboard for places, Dhaka/Bangladesh/World geography, driving/walking routes, satellite or 3D tilt view, zoom, or live GPS.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: '"search" | "route" | "satellite" | "3d" | "zoom_in" | "zoom_out" | "set_zoom" | "my_location" | "close"',
        },
        query: { type: Type.STRING },
        origin: { type: Type.STRING },
        destination: { type: Type.STRING },
        travelMode: { type: Type.STRING, description: '"DRIVE" | "WALK" | "TRANSIT" | "TWO_WHEELER"' },
        zoom: { type: Type.NUMBER },
        tilt: { type: Type.NUMBER },
        mapType: { type: Type.STRING, description: '"roadmap" | "satellite" | "hybrid" | "terrain"' },
      },
      required: ['action'],
    },
  },
  {
    name: 'playYouTubeOnBoard',
    description:
      'Search and play educational YouTube videos, Shorts, or full YouTube board player behind Madam on the Smartboard.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: '"search" | "play" | "shorts" | "full_app" | "close"' },
        query: { type: Type.STRING },
        videoId: { type: Type.STRING },
        mode: { type: Type.STRING, description: '"clean" | "shorts" | "full_app"' },
      },
      required: ['action'],
    },
  },
  {
    name: 'showSmartBoardImage',
    description:
      'Search and project a high-resolution educational photo or illustration cleanly on the Smartboard behind Madam, or move/resize/cycle/close it.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: '"search" | "show" | "move" | "resize" | "next" | "prev" | "close"',
        },
        query: { type: Type.STRING },
        position: { type: Type.STRING, description: '"left" | "right" | "center" | "top" | "bottom"' },
        size: { type: Type.STRING, description: '"small" | "medium" | "large" | "smaller" | "larger" | "reset"' },
      },
      required: ['action'],
    },
  },
  {
    name: 'researchOnGoogle',
    description:
      'Open Google Search on the Smartboard, perform real-time Google searches, open search results or websites in the board reader, switch language en/bn, scroll, or close.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: '"home" | "search" | "open_result" | "site_search" | "scroll" | "switch_language" | "back" | "close"',
        },
        query: { type: Type.STRING },
        url: { type: Type.STRING },
        resultIndex: { type: Type.NUMBER },
        siteHost: { type: Type.STRING },
        language: { type: Type.STRING, description: '"en" | "bn"' },
        direction: { type: Type.STRING, description: '"up" | "down"' },
      },
      required: ['action'],
    },
  },
];

// Stream custom SVG art via gemini-4-hydrogen
async function streamSvgArtToClient(
  clientWs: WebSocket,
  artPrompt: string,
  editTarget?: { targetPart: string; instruction: string },
) {
  try {
    const apiKey = getGeminiApiKey();
    if (!apiKey) return;
    const { ai } = getAiClients();

    const prompt = editTarget
      ? `Generate ONLY a single valid SVG <g id="${editTarget.targetPart}">...</g> fragment or full replacement <svg viewBox="0 0 640 360" xmlns="http://www.w3.org/2000/svg">...</svg> fragment that cleanly modifies "${editTarget.targetPart}" according to: ${editTarget.instruction}. Use bright crisp strokes on transparent background (cyan #38bdf8, gold #facc15, emerald #4ade80, coral #fb7185, white #f8fafc). No markdown fences, no explanations.`
      : `Draw a clean, high-contrast educational scientific/classroom vector diagram on a transparent dark Smartboard canvas (<svg viewBox="0 0 640 360" xmlns="http://www.w3.org/2000/svg">) illustrating: ${artPrompt}.
Rules:
- Wrap logical visual components in <g id="..."> groups (e.g. id="main-structure", id="labels", id="arrows").
- Use glowing chalk-neon strokes (#38bdf8, #4ade80, #facc15, #f472b6, #e2e8f0), readable font-size="14" labels, clean arrows & fills.
- Output ONLY raw SVG XML starting with <svg and ending with </svg>. No markdown backticks.`;

    const stream = await createInteractionResilient(ai, {
      input: prompt,
      stream: true,
      store: false,
    });

    if (!editTarget && clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify({ type: 'board_svg_patch', reset: true, chunk: '' }));
    }

    for await (const event of stream as AsyncIterable<any>) {
      if (clientWs.readyState !== WebSocket.OPEN) break;
      if (event?.event_type === 'step.delta' && event?.delta?.type === 'text' && event?.delta?.text) {
        const cleaned = String(event.delta.text).replace(/```svg|```xml|```/g, '');
        if (cleaned) {
          clientWs.send(
            JSON.stringify({
              type: 'board_svg_patch',
              reset: false,
              targetPart: editTarget?.targetPart,
              chunk: cleaned,
            }),
          );
        }
      }
    }
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify({ type: 'board_svg_done', targetPart: editTarget?.targetPart }));
    }
  } catch (err) {
    console.warn('[SmartClass] SVG streaming failed:', err);
  }
}

// ---------- Image Search Helpers ----------
interface ImageSearchResult {
  id: string;
  title: string;
  source: string;
  url: string;
  thumbnail: string;
  proxyUrl: string;
  width?: number;
  height?: number;
}

function isCleanImageUrl(urlStr: string): boolean {
  if (!urlStr || !urlStr.startsWith('http')) return false;
  const lower = urlStr.toLowerCase();
  if (lower.endsWith('.svg') || lower.includes('/favicon')) return false;
  return !WATERMARK_HOST_PATTERNS.some((p) => lower.includes(p.toLowerCase()));
}

async function searchDuckDuckGoImages(query: string, limit = 14): Promise<ImageSearchResult[]> {
  try {
    const tokenRes = await fetch(`https://duckduckgo.com/?q=${encodeURIComponent(query)}&iax=images&ia=images`, {
      headers: { 'User-Agent': USER_AGENT_BROWSER },
      signal: AbortSignal.timeout(7000),
    });
    const html = await tokenRes.text();
    const vqdMatch = html.match(/vqd=["']?([a-zA-Z0-9-]+)["']?/) || html.match(/vqd=([a-zA-Z0-9-]+)/);
    if (!vqdMatch) return [];
    const vqd = vqdMatch[1];

    const iRes = await fetch(
      `https://duckduckgo.com/i.js?l=us-en&o=json&q=${encodeURIComponent(query)}&vqd=${encodeURIComponent(vqd)}&f=,,,,,&p=1`,
      {
        headers: {
          'User-Agent': USER_AGENT_BROWSER,
          Referer: 'https://duckduckgo.com/',
        },
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!iRes.ok) return [];
    const json = (await iRes.json()) as { results?: any[] };
    const seen = new Set<string>();
    const out: ImageSearchResult[] = [];
    for (const item of json.results || []) {
      const imgUrl = String(item?.image || '');
      const thumbUrl = String(item?.thumbnail || imgUrl);
      if (!isCleanImageUrl(imgUrl) || seen.has(imgUrl)) continue;
      seen.add(imgUrl);
      out.push({
        id: `ddg_${crypto.createHash('md5').update(imgUrl).digest('hex').slice(0, 10)}`,
        title: stripCjk(String(item?.title || query)) || query,
        source: String(item?.source || 'Web'),
        url: imgUrl,
        thumbnail: thumbUrl,
        proxyUrl: `/api/images/proxy?url=${encodeURIComponent(imgUrl)}`,
        width: Number(item?.width) || undefined,
        height: Number(item?.height) || undefined,
      });
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function searchWikimediaImages(query: string, limit = 10): Promise<ImageSearchResult[]> {
  try {
    const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      query,
    )}&gsrnamespace=6&gsrlimit=${limit}&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=1280&format=json&origin=*`;
    const res = await fetch(apiUrl, {
      headers: { 'User-Agent': 'MotherlandSmartClass/1.0' },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { query?: { pages?: Record<string, any> } };
    const pages = Object.values(json.query?.pages || {});
    const out: ImageSearchResult[] = [];
    for (const page of pages) {
      const info = page?.imageinfo?.[0];
      const url = String(info?.thumburl || info?.url || '');
      if (!url || !isCleanImageUrl(url)) continue;
      const cleanTitle = stripCjk(String(page?.title || query).replace(/^File:/i, '').replace(/\.[^.]+$/, ''));
      out.push({
        id: `wiki_${page?.pageid || crypto.randomBytes(4).toString('hex')}`,
        title: cleanTitle || query,
        source: 'Wikimedia Commons',
        url,
        thumbnail: url,
        proxyUrl: `/api/images/proxy?url=${encodeURIComponent(url)}`,
        width: Number(info?.thumbwidth || info?.width) || undefined,
        height: Number(info?.thumbheight || info?.height) || undefined,
      });
    }
    return out;
  } catch {
    return [];
  }
}

// ---------- Google Search Simulation Helpers ----------
interface GoogleSerpResult {
  title: string;
  url: string;
  displayUrl: string;
  snippet: string;
  favicon: string;
}

async function fetchDuckDuckGoHtmlSerp(query: string, limit = 8): Promise<GoogleSerpResult[]> {
  try {
    const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      headers: {
        'User-Agent': USER_AGENT_BROWSER,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(9000),
    });
    const html = await res.text();
    const blocks = html.split(/class="result results_links/i).slice(1);
    const out: GoogleSerpResult[] = [];
    const seenUrls = new Set<string>();

    for (const block of blocks) {
      const hrefMatch = block.match(/class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!hrefMatch) continue;
      let targetUrl = decodeHtmlEntities(hrefMatch[1]);
      if (targetUrl.includes('uddg=')) {
        try {
          const u = new URL(targetUrl.startsWith('//') ? `https:${targetUrl}` : targetUrl);
          const uddg = u.searchParams.get('uddg');
          if (uddg) targetUrl = uddg;
        } catch {}
      }
      if (!targetUrl.startsWith('http') || seenUrls.has(targetUrl)) continue;
      const title = stripCjk(stripTags(hrefMatch[2]));
      const snippetMatch = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i);
      const snippet = stripCjk(stripTags(snippetMatch?.[1] || ''));
      if (!title || CJK_REGEX.test(title)) continue;

      let host = 'web';
      try {
        host = new URL(targetUrl).hostname.replace(/^www\./, '');
      } catch {}
      seenUrls.add(targetUrl);
      out.push({
        title,
        url: targetUrl,
        displayUrl: targetUrl,
        snippet: snippet || title,
        favicon: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=32`,
      });
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchWikipediaSummary(query: string): Promise<{
  title: string;
  extract: string;
  url: string;
  thumbnail?: string;
} | null> {
  try {
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(
      query,
    )}&limit=1&namespace=0&format=json`;
    const sRes = await fetch(searchUrl, {
      headers: { 'User-Agent': 'MotherlandSmartClass/1.0' },
      signal: AbortSignal.timeout(5000),
    });
    if (!sRes.ok) return null;
    const arr = (await sRes.json()) as [string, string[], string[], string[]];
    const title = arr?.[1]?.[0];
    if (!title) return null;
    const sumRes = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`,
      {
        headers: { 'User-Agent': 'MotherlandSmartClass/1.0' },
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!sumRes.ok) return null;
    const sumJson = (await sumRes.json()) as any;
    if (!sumJson?.extract) return null;
    return {
      title: String(sumJson.title || title),
      extract: stripCjk(String(sumJson.extract)),
      url: String(sumJson.content_urls?.desktop?.page || arr?.[3]?.[0] || ''),
      thumbnail: sumJson.thumbnail?.source || undefined,
    };
  } catch {
    return null;
  }
}

export interface SmartClassServerHelpers {
  searchYouTubeWebRich?: (query: string, page?: number, limit?: number) => Promise<{ items: any[] }>;
  getYouTubeApiKey?: () => string;
  getGeminiApiKey?: () => string;
}

export function registerSmartClassRoutes(app: Express, helpers: SmartClassServerHelpers = {}) {
  if (helpers.getGeminiApiKey) {
    runtimeGeminiKeyGetter = helpers.getGeminiApiKey;
  }
  const smartClassWss = new WebSocketServer({ noServer: true });
  const ttsCache = new Map<string, Buffer>();

  smartClassWss.on('connection', (clientWs: WebSocket) => {
    let liveSession: any = null;
    let sessionConfig: {
      personaId?: TeacherPersonaId;
      classLevel?: ClassLevelId;
      subject?: string;
      strictMode?: boolean;
    } = {};
    let connectingPromise: Promise<any> | null = null;
    let closed = false;

    const sendJson = (payload: Record<string, any>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const connectGeminiLive = async (cfg: typeof sessionConfig) => {
      if (liveSession) return liveSession;
      if (connectingPromise) return connectingPromise;

      connectingPromise = (async () => {
        const apiKey = getGeminiApiKey();
        if (!apiKey) {
          sendJson({ type: 'error', message: 'GEMINI_API_KEY missing on server.' });
          return null;
        }
        const { liveAi } = getAiClients();
        const persona = getPersona(cfg.personaId);

        const session = await liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: persona.voiceName },
              },
            },
            realtimeInputConfig: {
              activityHandling: ActivityHandling.START_OF_ACTIVITY_INTERRUPTS,
              automaticActivityDetection: {
                disabled: false,
                prefixPaddingMs: 280,
                silenceDurationMs: 780,
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: buildTeacherSystemInstruction(cfg),
            tools: [{ functionDeclarations: SMARTCLASS_TOOL_DECLARATIONS }],
          },
          callbacks: {
            onopen: () => {
              sendJson({ type: 'ready', personaId: persona.id });
            },
            onmessage: (message: LiveServerMessage) => {
              if (closed) return;

              // Audio & text parts
              const parts = message.serverContent?.modelTurn?.parts ?? [];
              for (const part of parts) {
                if (part.inlineData?.data) {
                  sendJson({ type: 'audio', data: part.inlineData.data });
                }
              }

              // Transcriptions
              const inText = (message.serverContent as any)?.inputTranscription?.text;
              if (inText) {
                sendJson({ type: 'input_transcription', text: inText });
              }
              const outText = (message.serverContent as any)?.outputTranscription?.text;
              if (outText) {
                sendJson({ type: 'output_transcription', text: outText });
              }

              if (message.serverContent?.interrupted) {
                sendJson({ type: 'interrupted' });
              }
              if (message.serverContent?.turnComplete) {
                sendJson({ type: 'turn_complete' });
              }

              // Tool calls (8 classroom tools)
              const calls = message.toolCall?.functionCalls ?? [];
              if (calls.length > 0) {
                const functionResponses: Array<{ id?: string; name?: string; response: Record<string, any> }> = [];
                for (const call of calls) {
                  const name = call.name || '';
                  const args = (call.args || {}) as Record<string, any>;
                  sendJson({ type: 'tool_call', name, args });

                  if (name === 'writeOnSmartBoard' && (args.diagramType === 'custom_art' || (!args.diagramType && args.artPrompt))) {
                    const artPrompt = String(args.artPrompt || args.title || 'Educational classroom diagram');
                    void streamSvgArtToClient(clientWs, artPrompt);
                  } else if (name === 'editSmartBoardDrawing') {
                    void streamSvgArtToClient(
                      clientWs,
                      String(args.instruction || 'Update diagram'),
                      {
                        targetPart: String(args.targetPart || 'main-structure'),
                        instruction: String(args.instruction || ''),
                      },
                    );
                  }

                  functionResponses.push({
                    id: call.id,
                    name,
                    response: { ok: true, applied: true, tool: name },
                  });
                }

                try {
                  session.sendToolResponse({ functionResponses });
                } catch (err) {
                  console.warn('[SmartClass] sendToolResponse error:', err);
                }
              }
            },
            onerror: (err: any) => {
              console.warn('[SmartClass Live Error]', err);
              sendJson({ type: 'error', message: err?.message || 'Live classroom connection error' });
            },
            onclose: () => {
              if (!closed) {
                sendJson({ type: 'closed' });
              }
            },
          },
        });

        liveSession = session;
        return session;
      })();

      return connectingPromise;
    };

    clientWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          personaId?: TeacherPersonaId;
          classLevel?: ClassLevelId;
          subject?: string;
          strictMode?: boolean;
          data?: string;
          mimeType?: string;
          text?: string;
          prompt?: string;
        };

        if (msg.type === 'config') {
          sessionConfig = {
            personaId: msg.personaId || sessionConfig.personaId || 'mahbuba',
            classLevel: msg.classLevel || sessionConfig.classLevel || 'auto',
            subject: msg.subject || sessionConfig.subject || 'সব বিষয় (All Subjects)',
            strictMode: typeof msg.strictMode === 'boolean' ? msg.strictMode : Boolean(sessionConfig.strictMode),
          };
          if (liveSession && typeof liveSession.sendContextUpdate === 'function') {
            try {
              liveSession.sendContextUpdate({
                systemInstruction: buildTeacherSystemInstruction(sessionConfig),
              });
              sendJson({ type: 'ready', personaId: sessionConfig.personaId });
              return;
            } catch {}
          }
          const session = await connectGeminiLive(sessionConfig);
          if (session && msg.text) {
            session.sendClientContent({
              turns: [{ role: 'user', parts: [{ text: msg.text }] }],
              turnComplete: true,
            });
          }
          return;
        }

        const session = liveSession || (await connectGeminiLive(sessionConfig));
        if (!session) return;

        if (msg.type === 'audio' && msg.data) {
          session.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } else if (msg.type === 'text' && msg.text) {
          session.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: msg.text }] }],
            turnComplete: true,
          });
        } else if (msg.type === 'image' && msg.data) {
          const cleanB64 = msg.data.includes(',') ? msg.data.split(',')[1] : msg.data;
          session.sendClientContent({
            turns: [
              {
                role: 'user',
                parts: [
                  {
                    inlineData: {
                      mimeType: msg.mimeType || 'image/jpeg',
                      data: cleanB64,
                    },
                  },
                  {
                    text:
                      msg.prompt ||
                      'ম্যাডাম, এই ছবিতে থাকা প্রশ্ন বা বিষয়টা বোর্ডে ধাপে ধাপে লিখে আমাকে বুঝিয়ে দিন।',
                  },
                ],
              },
            ],
            turnComplete: true,
          });
        } else if (msg.type === 'end') {
          closed = true;
          try {
            liveSession?.close?.();
          } catch {}
        }
      } catch (err) {
        console.warn('[SmartClass WS msg error]', err);
      }
    });

    clientWs.on('close', () => {
      closed = true;
      try {
        liveSession?.close?.();
      } catch {}
      liveSession = null;
    });
  });

  // 1. Structured Lesson Helper: POST /api/teacher/ask
  app.post('/api/teacher/ask', async (req: Request, res: Response) => {
    try {
      const { prompt, personaId, classLevel, subject, strictMode, imageBase64, mimeType } = (req.body || {}) as {
        prompt?: string;
        personaId?: TeacherPersonaId;
        classLevel?: ClassLevelId;
        subject?: string;
        strictMode?: boolean;
        imageBase64?: string;
        mimeType?: string;
      };
      if (!prompt && !imageBase64) {
        return res.status(400).json({ error: 'Prompt or image required' });
      }
      const { ai } = getAiClients();
      const inputBlocks: any[] = [];
      if (imageBase64) {
        const cleanB64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
        inputBlocks.push({
          type: 'image',
          mime_type: mimeType || 'image/jpeg',
          data: cleanB64,
        });
      }
      inputBlocks.push({
        type: 'text',
        text: prompt || 'এই ছবিটির প্রশ্ন বা টপিক বাংলায় ধাপে ধাপে সমাধান করে বোর্ডে লিখুন।',
      });

      const interaction = await createInteractionResilient(ai, {
        input: inputBlocks,
        system_instruction: buildTeacherSystemInstruction({ personaId, classLevel, subject, strictMode }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              spokenReplyBn: { type: 'string' },
              board: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  animationMode: { type: 'string' },
                  diagramType: { type: 'string' },
                  steps: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        type: { type: 'string' },
                        text: { type: 'string' },
                      },
                      required: ['type', 'text'],
                    },
                  },
                },
                required: ['title', 'steps'],
              },
            },
            required: ['spokenReplyBn', 'board'],
          },
        },
        store: false,
      });

      const parsed = JSON.parse(interaction.output_text || '{}');
      return res.json(parsed);
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Teacher AI ask failed' });
    }
  });

  // 2. Fallback Teacher TTS: POST /api/teacher/speak
  app.post('/api/teacher/speak', async (req: Request, res: Response) => {
    try {
      const text = String(req.body?.text || '').trim().slice(0, 1400);
      if (!text) return res.status(400).json({ error: 'Text required' });

      const cacheKey = crypto.createHash('sha1').update(text).digest('hex');
      const cached = ttsCache.get(cacheKey);
      if (cached) {
        res.setHeader('Content-Type', 'audio/mpeg');
        return res.send(cached);
      }

      const tmpFile = path.join(os.tmpdir(), `sc_tts_${cacheKey}.mp3`);
      try {
        const hasBangla = /[\u0980-\u09FF]/.test(text);
        const tts = new EdgeTTS({
          voice: hasBangla ? 'bn-BD-NabanitaNeural' : 'en-US-JennyNeural',
          lang: hasBangla ? 'bn-BD' : 'en-US',
          outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
        });
        await tts.ttsPromise(text, tmpFile);
        const audioBuf = await fs.readFile(tmpFile);
        await fs.unlink(tmpFile).catch(() => {});
        if (ttsCache.size > 40) {
          const oldest = ttsCache.keys().next().value;
          if (oldest) ttsCache.delete(oldest);
        }
        ttsCache.set(cacheKey, audioBuf);
        res.setHeader('Content-Type', 'audio/mpeg');
        return res.send(audioBuf);
      } catch {
        const { audioAi } = getAiClients();
        const interaction = await audioAi.interactions.create({
          model: 'gemini-3.8-flash-lite-tts',
          input: text,
          response_format: { type: 'audio', mime_type: 'audio/wav' },
          store: false,
        });
        const outAudio = interaction.output_audio;
        if (!outAudio?.data) throw new Error('TTS generation returned no audio');
        const buf = Buffer.from(outAudio.data, 'base64');
        res.setHeader('Content-Type', outAudio.mime_type || 'audio/wav');
        return res.send(buf);
      }
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'TTS failed' });
    }
  });

  // 3. Fallback Audio Transcription: POST /api/teacher/transcribe
  app.post('/api/teacher/transcribe', async (req: Request, res: Response) => {
    try {
      const { audioBase64, mimeType } = (req.body || {}) as { audioBase64?: string; mimeType?: string };
      if (!audioBase64) return res.status(400).json({ error: 'audioBase64 required' });
      const cleanB64 = audioBase64.includes(',') ? audioBase64.split(',')[1] : audioBase64;
      const { ai } = getAiClients();
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            mime_type: mimeType || 'audio/webm',
            data: cleanB64,
          },
          {
            type: 'text',
            text: 'Transcribe the student speech accurately in Bengali or English as spoken.',
          },
        ],
        store: false,
      });
      return res.json({ text: (interaction.output_text || '').trim() });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Transcription failed' });
    }
  });

  // 4. Smartboard YouTube Search: POST /api/youtube/search
  app.post('/api/youtube/search', async (req: Request, res: Response) => {
    try {
      const query = normalizeBanglaSearchAlias(String(req.body?.query || 'science experiment'));
      const maxResults = Math.min(24, Math.max(4, Number(req.body?.maxResults) || 12));
      const mode = String(req.body?.mode || 'clean');
      const apiKey = String((helpers.getYouTubeApiKey ? helpers.getYouTubeApiKey() : '') || process.env.YOUTUBE_API_KEY || '').trim();

      if (apiKey) {
        try {
          const ytUrl = new URL('https://www.googleapis.com/youtube/v3/search');
          ytUrl.searchParams.set('part', 'snippet');
          ytUrl.searchParams.set('type', 'video');
          ytUrl.searchParams.set('videoEmbeddable', 'true');
          ytUrl.searchParams.set('maxResults', String(maxResults));
          ytUrl.searchParams.set('q', mode === 'shorts' ? `${query} #shorts` : query);
          ytUrl.searchParams.set('key', apiKey);
          const ytRes = await fetch(ytUrl.toString(), { signal: AbortSignal.timeout(7000) });
          if (ytRes.ok) {
            const ytJson = (await ytRes.json()) as { items?: any[] };
            const items = (ytJson.items || [])
              .filter((it) => it?.id?.videoId && !CJK_REGEX.test(String(it?.snippet?.title || '')))
              .map((it) => ({
                id: it.id.videoId,
                videoId: it.id.videoId,
                title: decodeHtmlEntities(String(it.snippet?.title || '')),
                channelTitle: decodeHtmlEntities(String(it.snippet?.channelTitle || 'YouTube')),
                thumbnail:
                  it.snippet?.thumbnails?.high?.url ||
                  it.snippet?.thumbnails?.medium?.url ||
                  `https://i.ytimg.com/vi/${it.id.videoId}/hqdefault.jpg`,
                publishedAt: it.snippet?.publishedAt || '',
                duration: mode === 'shorts' ? '0:45' : '',
              }));
            if (items.length > 0) {
              return res.json({ items, source: 'youtube_api' });
            }
          }
        } catch {}
      }

      if (helpers.searchYouTubeWebRich) {
        const rich = await helpers.searchYouTubeWebRich(
          mode === 'shorts' ? `${query} shorts` : query,
          1,
          maxResults,
        );
        const cleanItems = (rich.items || [])
          .filter((it: any) => !CJK_REGEX.test(String(it?.title || '')))
          .map((it: any) => {
            const vid = String(it.youtubeId || it.videoId || it.id || '');
            return {
              id: vid,
              videoId: vid,
              title: String(it.title || ''),
              channelTitle: String(it.channel?.title || it.channelTitle || it.authorName || 'YouTube'),
              thumbnail:
                it.thumbnailUrl ||
                it.thumbnail ||
                `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
              duration: it.duration || '',
              views: it.stats?.views ? `${it.stats.views} views` : it.views || '',
            };
          })
          .filter((it: any) => it.videoId);
        if (cleanItems.length > 0) {
          return res.json({ items: cleanItems, source: 'web_rich' });
        }
      }

      // Direct YouTube HTML fallback
      const ytPage = await fetch(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(
          mode === 'shorts' ? `${query} #shorts` : query,
        )}`,
        {
          headers: { 'User-Agent': USER_AGENT_BROWSER, 'Accept-Language': 'en-US,en;q=0.9' },
          signal: AbortSignal.timeout(8000),
        },
      );
      const html = await ytPage.text();
      const idMatches = Array.from(html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g));
      const seen = new Set<string>();
      const fallbackItems: any[] = [];
      for (const m of idMatches) {
        const vid = m[1];
        if (seen.has(vid)) continue;
        seen.add(vid);
        fallbackItems.push({
          id: vid,
          videoId: vid,
          title: `${query} · Video ${fallbackItems.length + 1}`,
          channelTitle: 'YouTube',
          thumbnail: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
        });
        if (fallbackItems.length >= maxResults) break;
      }
      return res.json({ items: fallbackItems, source: 'web_fallback' });
    } catch (err: any) {
      return res.status(500).json({ items: [], error: err?.message || 'YouTube search error' });
    }
  });

  // 5. Smartboard Clean Image Search: POST /api/images/search
  const imageSearchCache = new Map<string, { ts: number; images: ImageSearchResult[] }>();
  app.post('/api/images/search', async (req: Request, res: Response) => {
    try {
      const rawQuery = String(req.body?.query || 'human heart anatomy diagram').trim();
      const query = normalizeBanglaSearchAlias(rawQuery);
      const cacheKey = query.toLowerCase();
      const cached = imageSearchCache.get(cacheKey);
      if (cached && Date.now() - cached.ts < 5 * 60 * 1000 && cached.images.length > 0) {
        return res.json({ images: cached.images, query });
      }

      const [ddg, wiki] = await Promise.all([
        searchDuckDuckGoImages(query, 10),
        searchWikimediaImages(query, 8),
      ]);
      const merged: ImageSearchResult[] = [];
      const seen = new Set<string>();
      for (const item of [...ddg.slice(0, 4), ...wiki, ...ddg.slice(4)]) {
        if (!item.url || seen.has(item.url)) continue;
        seen.add(item.url);
        merged.push(item);
      }
      const sliced = merged.slice(0, 16);
      if (sliced.length > 0) {
        if (imageSearchCache.size > 40) {
          const oldest = imageSearchCache.keys().next().value;
          if (oldest) imageSearchCache.delete(oldest);
        }
        imageSearchCache.set(cacheKey, { ts: Date.now(), images: sliced });
      }
      return res.json({ images: sliced, query });
    } catch (err: any) {
      return res.status(500).json({ images: [], error: err?.message || 'Image search failed' });
    }
  });

  // 6. SSRF-Safe Smartboard Image Proxy: GET /api/images/proxy
  app.get('/api/images/proxy', async (req: Request, res: Response) => {
    const fetchSafeImage = async (rawUrl: string, timeoutMs: number) => {
      const parsed = await assertSafeExternalUrl(rawUrl);
      const isWikimedia = parsed.hostname.endsWith('wikimedia.org') || parsed.hostname.endsWith('wikipedia.org');
      const headers: Record<string, string> = isWikimedia
        ? {
            'User-Agent': 'MotherlandSmartClass/1.0 (educational-smartboard)',
            Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5',
          }
        : {
            'User-Agent': USER_AGENT_BROWSER,
            Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5',
            Referer: `${parsed.origin}/`,
          };
      const upstream = await fetch(parsed.toString(), {
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`);
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (!contentType.startsWith('image/')) {
        throw new Error('Not an image');
      }
      const arrayBuf = await upstream.arrayBuffer();
      if (arrayBuf.byteLength > 12 * 1024 * 1024) {
        throw new Error('Image too large');
      }
      return { contentType, buffer: Buffer.from(arrayBuf) };
    };

    try {
      const targetUrl = String(req.query.url || '').trim();
      const fallbackUrl = String(req.query.fallback || '').trim();
      if (!targetUrl) return res.status(400).send('Missing url');

      let payload: { contentType: string; buffer: Buffer };
      try {
        payload = await fetchSafeImage(targetUrl, fallbackUrl ? 3800 : 8000);
      } catch (primaryErr) {
        if (!fallbackUrl || fallbackUrl === targetUrl) throw primaryErr;
        payload = await fetchSafeImage(fallbackUrl, 5000);
      }

      res.setHeader('Content-Type', payload.contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(payload.buffer);
    } catch (err: any) {
      return res.status(400).send(err?.message || 'Proxy blocked');
    }
  });

  // 7. Google Search Engine + AI Overview + Knowledge Panel: POST /api/google/search
  app.post('/api/google/search', async (req: Request, res: Response) => {
    try {
      const rawQuery = String(req.body?.query || '').trim();
      const siteHost = String(req.body?.siteHost || '').trim();
      const requestedLang = req.body?.language === 'bn' ? 'bn' : /[\u0980-\u09FF]/.test(rawQuery) ? 'bn' : 'en';
      if (!rawQuery) return res.json({ query: '', language: requestedLang, results: [], images: [], videos: [] });

      const normalized = normalizeBanglaSearchAlias(rawQuery);
      const effectiveQuery = siteHost ? `site:${siteHost} ${normalized}` : normalized;

      const [serpResults, wikiSummary, images] = await Promise.all([
        fetchDuckDuckGoHtmlSerp(effectiveQuery, 8),
        siteHost ? Promise.resolve(null) : fetchWikipediaSummary(normalized),
        searchDuckDuckGoImages(normalized, 6),
      ]);

      let aiOverview = '';
      try {
        const apiKey = getGeminiApiKey();
        if (apiKey) {
          const { ai } = getAiClients();
          const interaction = await Promise.race([
            createInteractionResilient(ai, {
              input: `Write a clear, concise 2-3 sentence Google AI Overview answering "${rawQuery}" in ${
                requestedLang === 'bn' ? 'Bengali' : 'English'
              }. Base it strictly on facts. Snippets context: ${serpResults
                .slice(0, 3)
                .map((r) => `${r.title}: ${r.snippet}`)
                .join(' | ')}`,
              store: false,
            }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
          ]);
          if (interaction?.output_text) {
            aiOverview = stripCjk((interaction.output_text || '').trim());
          }
        }
      } catch {}

      const relatedSearches = serpResults
        .slice(0, 4)
        .map((r) => r.title.split(/\s*[-|–:]\s*/)[0].trim())
        .filter((t) => t.length >= 3 && t.length <= 48);

      return res.json({
        query: rawQuery,
        normalizedQuery: normalized,
        language: requestedLang,
        aiOverview: aiOverview || wikiSummary?.extract?.slice(0, 320) || '',
        knowledgePanel: wikiSummary
          ? {
              title: wikiSummary.title,
              subtitle: 'Wikipedia · Reference',
              summary: wikiSummary.extract,
              description: wikiSummary.extract,
              url: wikiSummary.url,
              image: wikiSummary.thumbnail ? `/api/images/proxy?url=${encodeURIComponent(wikiSummary.thumbnail)}` : undefined,
            }
          : null,
        organicResults: serpResults,
        results: serpResults,
        peopleAlsoAsk: [],
        relatedSearches,
        images,
        videos: [],
      });
    } catch (err: any) {
      return res.status(500).json({
        error: err?.message || 'Google search failed',
        organicResults: [],
        results: [],
      });
    }
  });

  // 8. In-Board Web Browser Reader: POST /api/google/read
  app.post('/api/google/read', async (req: Request, res: Response) => {
    try {
      const targetUrl = String(req.body?.url || '').trim();
      const parsed = await assertSafeExternalUrl(targetUrl);
      const pageRes = await fetch(parsed.toString(), {
        headers: { 'User-Agent': USER_AGENT_BROWSER, 'Accept-Language': 'en-US,en;q=0.9' },
        signal: AbortSignal.timeout(10000),
      });
      const html = await pageRes.text();
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const title = stripCjk(stripTags(titleMatch?.[1] || parsed.hostname));

      const cleanedHtml = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');

      const pMatches = Array.from(cleanedHtml.matchAll(/<(p|h1|h2|h3|li)[^>]*>([\s\S]*?)<\/\1>/gi));
      const paragraphs: string[] = [];
      for (const m of pMatches) {
        const text = stripCjk(stripTags(m[2]));
        if (text.length >= 28 && !paragraphs.includes(text)) {
          paragraphs.push(text);
        }
        if (paragraphs.length >= 22) break;
      }

      const linkMatches = Array.from(cleanedHtml.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi));
      const links: Array<{ title: string; text: string; url: string }> = [];
      const seenLinks = new Set<string>();
      for (const m of linkMatches) {
        const href = m[1];
        const label = stripCjk(stripTags(m[2]));
        if (!label || label.length < 3 || href.startsWith('#') || href.startsWith('javascript:')) continue;
        try {
          const abs = new URL(href, parsed).toString();
          if (!abs.startsWith('http') || seenLinks.has(abs)) continue;
          seenLinks.add(abs);
          const cleanLabel = label.slice(0, 72);
          links.push({ title: cleanLabel, text: cleanLabel, url: abs });
          if (links.length >= 16) break;
        } catch {}
      }

      return res.json({
        url: parsed.toString(),
        hostname: parsed.hostname.replace(/^www\./, ''),
        title: title || parsed.hostname,
        paragraphs: paragraphs.length ? paragraphs : ['এই পৃষ্ঠার মূল পাঠ্য সরাসরি ব্রাউজারে লোড হয়েছে।'],
        links,
      });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Unable to read webpage' });
    }
  });

  // 9. Google SERP EN <-> BN Localization: POST /api/google/localize
  app.post('/api/google/localize', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        bundle?: {
          query?: string;
          normalizedQuery?: string;
          aiOverview?: string;
          knowledgePanel?: { title?: string; subtitle?: string; summary?: string; description?: string; url?: string } | null;
          organicResults?: GoogleSerpResult[];
          results?: GoogleSerpResult[];
          peopleAlsoAsk?: string[];
          relatedSearches?: string[];
        };
        aiOverview?: string;
        knowledgePanel?: { title?: string; description?: string; summary?: string } | null;
        results?: GoogleSerpResult[];
        targetLanguage?: 'en' | 'bn';
        language?: 'en' | 'bn';
      };

      const sourceBundle = body.bundle || {
        aiOverview: body.aiOverview,
        knowledgePanel: body.knowledgePanel,
        organicResults: body.results || [],
        results: body.results || [],
        relatedSearches: [] as string[],
        peopleAlsoAsk: [] as string[],
      };
      const nextLang = (body.language || body.targetLanguage) === 'bn' ? 'bn' : 'en';
      const langName = nextLang === 'bn' ? 'Bengali' : 'English';
      const sourceResults = sourceBundle.organicResults || sourceBundle.results || [];

      const { ai } = getAiClients();
      const interaction = await createInteractionResilient(ai, {
        input: JSON.stringify({
          aiOverview: sourceBundle.aiOverview || '',
          knowledgePanel: sourceBundle.knowledgePanel
            ? {
                title: sourceBundle.knowledgePanel.title || '',
                summary: sourceBundle.knowledgePanel.summary || sourceBundle.knowledgePanel.description || '',
              }
            : null,
          organicResults: sourceResults.slice(0, 8),
          relatedSearches: (sourceBundle.relatedSearches || []).slice(0, 6),
        }),
        system_instruction: `Translate all human-readable fields (aiOverview, knowledgePanel.title, knowledgePanel.summary, each organicResults[i].title and organicResults[i].snippet, and relatedSearches strings) cleanly into natural ${langName}. Keep all URLs and displayUrl unchanged. Return valid JSON matching the exact input structure.`,
        response_format: { type: 'text', mime_type: 'application/json' },
        store: false,
      });

      const parsed = JSON.parse(interaction.output_text || '{}');
      const localizedResults = Array.isArray(parsed.organicResults) ? parsed.organicResults : sourceResults;
      return res.json({
        ...sourceBundle,
        ...parsed,
        knowledgePanel: sourceBundle.knowledgePanel
          ? {
              ...sourceBundle.knowledgePanel,
              ...(parsed.knowledgePanel || {}),
            }
          : null,
        organicResults: localizedResults,
        results: localizedResults,
        peopleAlsoAsk: sourceBundle.peopleAlsoAsk || [],
        relatedSearches: Array.isArray(parsed.relatedSearches)
          ? parsed.relatedSearches
          : sourceBundle.relatedSearches || [],
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Localization failed' });
    }
  });

  const handleSmartClassUpgrade = (
    request: http.IncomingMessage,
    socket: any,
    head: Buffer,
    pathname: string,
  ): boolean => {
    if (pathname !== '/api/live') return false;
    if (socket.destroyed) return true;
    smartClassWss.handleUpgrade(request, socket, head, (ws) => {
      smartClassWss.emit('connection', ws, request);
    });
    return true;
  };

  return { handleSmartClassUpgrade };
}
