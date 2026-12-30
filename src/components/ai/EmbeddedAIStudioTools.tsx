import React, { useEffect, useRef, useState } from 'react';
import { Download, Palette, RefreshCw, Sparkles, Wand2 } from 'lucide-react';
import { serverlessMotherlandAIEngine } from '../../services/ai/serverlessMotherlandAIEngine';

type AspectOption = {
  id: '16:9' | '9:16' | '1:1';
  label: string;
  width: number;
  height: number;
};

const CANVAS_ASPECTS: AspectOption[] = [
  { id: '16:9', label: 'YouTube থাম্বনেইল (16:9)', width: 1280, height: 720 },
  { id: '9:16', label: 'স্টোরি / রিলস (9:16)', width: 720, height: 1280 },
  { id: '1:1', label: 'সোশ্যাল পোস্ট (1:1)', width: 1080, height: 1080 },
];

const CANVAS_THEMES = [
  { id: 'sunset', name: 'সোনালি সূর্যাস্ত', c1: '#1E1B4B', c2: '#9D174D', accent: '#FBBF24' },
  { id: 'ocean', name: 'গভীর নীল', c1: '#0F172A', c2: '#0369A1', accent: '#38BDF8' },
  { id: 'emerald', name: 'সবুজ প্রকৃতি', c1: '#052E16', c2: '#047857', accent: '#34D399' },
  { id: 'crimson', name: 'বোল্ড ক্রিমসন', c1: '#18181B', c2: '#B91C1C', accent: '#FB7185' },
];

export const CanvaEmbeddedStudio: React.FC = () => {
  const [aspectId, setAspectId] = useState<'16:9' | '9:16' | '1:1'>('16:9');
  const [themeId, setThemeId] = useState('sunset');
  const [badgeText, setBadgeText] = useState('MOTHERLAND SPECIAL');
  const [headline, setHeadline] = useState('নতুন ডিজিটাল অভিজ্ঞতা');
  const [subtext, setSubtext] = useState('পোস্টার, থাম্বনেইল ও ব্যানার তৈরি করুন এক ক্লিকে');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const activeAspect = CANVAS_ASPECTS.find((a) => a.id === aspectId) || CANVAS_ASPECTS[0];
  const activeTheme = CANVAS_THEMES.find((t) => t.id === themeId) || CANVAS_THEMES[0];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = activeAspect.width;
    canvas.height = activeAspect.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    grad.addColorStop(0, activeTheme.c1);
    grad.addColorStop(1, activeTheme.c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = activeTheme.accent;
    ctx.beginPath();
    ctx.arc(canvas.width * 0.84, canvas.height * 0.22, Math.min(canvas.width, canvas.height) * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(canvas.width * 0.14, canvas.height * 0.82, Math.min(canvas.width, canvas.height) * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const pad = Math.round(canvas.width * 0.08);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 3;
    ctx.strokeRect(pad * 0.5, pad * 0.5, canvas.width - pad, canvas.height - pad);

    if (badgeText.trim()) {
      ctx.fillStyle = activeTheme.accent;
      ctx.font = `700 ${Math.round(canvas.width * 0.024)}px sans-serif`;
      ctx.fillText(badgeText.trim().toUpperCase(), pad, canvas.height * 0.34);
    }

    ctx.fillStyle = '#FFFFFF';
    const titleSize = Math.round(canvas.width * (aspectId === '9:16' ? 0.075 : 0.056));
    ctx.font = `800 ${titleSize}px sans-serif`;
    const words = headline.trim().split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const w of words) {
      const next = current ? `${current} ${w}` : w;
      if (ctx.measureText(next).width > canvas.width - pad * 2 && current) {
        lines.push(current);
        current = w;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);

    let y = canvas.height * 0.48;
    for (const line of lines.slice(0, 4)) {
      ctx.fillText(line, pad, y);
      y += titleSize * 1.24;
    }

    if (subtext.trim()) {
      ctx.fillStyle = 'rgba(255,255,255,0.84)';
      const subSize = Math.round(canvas.width * (aspectId === '9:16' ? 0.036 : 0.026));
      ctx.font = `500 ${subSize}px sans-serif`;
      ctx.fillText(subtext.trim().slice(0, 72), pad, Math.min(canvas.height - pad, y + subSize * 0.8));
    }
  }, [activeAspect, activeTheme, aspectId, badgeText, headline, subtext]);

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `motherland-design-${aspectId.replace(':', 'x')}.png`;
    a.click();
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
            <Palette className="w-5 h-5 text-fuchsia-400" />
            <span>পোস্টার ও থাম্বনেইল ডিজাইন স্টুডিও</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            তাৎক্ষণিক কাস্টম গ্রাফিক্স তৈরি করে PNG হিসেবে ডাউনলোড করুন
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownload}
          className="min-h-[40px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs inline-flex items-center gap-1.5"
        >
          <Download className="w-4 h-4" />
          <span>PNG ডাউনলোড</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 space-y-4 bg-white/[0.04] border border-white/10 rounded-2xl p-4">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300">ক্যানভাস সাইজ</label>
            <div className="flex flex-wrap gap-1.5">
              {CANVAS_ASPECTS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAspectId(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                    aspectId === opt.id
                      ? 'bg-amber-400/20 border-amber-400/60 text-amber-200'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300">রঙের থিম</label>
            <div className="grid grid-cols-2 gap-2">
              {CANVAS_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setThemeId(t.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold border text-left transition-colors ${
                    themeId === t.id
                      ? 'bg-white/15 border-amber-400/60 text-white'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {t.name}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300">ব্যাজ টেক্সট</label>
            <input
              type="text"
              value={badgeText}
              onChange={(e) => setBadgeText(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#0B0F18] border border-white/15 text-sm text-white outline-none focus:border-amber-400/60"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300">মূল শিরোনাম</label>
            <input
              type="text"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#0B0F18] border border-white/15 text-sm text-white outline-none focus:border-amber-400/60"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300">সাবটাইটেল</label>
            <textarea
              rows={2}
              value={subtext}
              onChange={(e) => setSubtext(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#0B0F18] border border-white/15 text-sm text-white outline-none focus:border-amber-400/60 resize-none"
            />
          </div>
        </div>

        <div className="lg:col-span-7 bg-[#0B0F18] border border-white/10 rounded-2xl p-4 flex items-center justify-center">
          <canvas
            ref={canvasRef}
            className="max-w-full max-h-[420px] w-auto h-auto rounded-xl border border-white/15 shadow-2xl"
          />
        </div>
      </div>
    </div>
  );
};

const ART_STYLES = [
  { id: 'cyberpunk', label: 'সাইবারপাঙ্ক নিয়ন', palette: ['#090D16', '#311042', '#06B6D4', '#F43F5E'] },
  { id: 'cosmic', label: 'কসমিক ফ্যান্টাসি', palette: ['#030712', '#1E1B4B', '#A855F7', '#FBBF24'] },
  { id: 'watercolor', label: 'জলরঙ চিত্রকলা', palette: ['#0F172A', '#115E59', '#2DD4BF', '#FDE047'] },
  { id: 'golden', label: 'সোনালি স্থাপত্য', palette: ['#1C1917', '#451A03', '#D97706', '#FEF08A'] },
];

export const LeonardoEmbeddedStudio: React.FC = () => {
  const [prompt, setPrompt] = useState('Neon cyberpunk Dhaka skyline glowing rain reflections');
  const [styleId, setStyleId] = useState('cyberpunk');
  const [seed, setSeed] = useState(101);
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [aiCaption, setAiCaption] = useState('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const activeStyle = ART_STYLES.find((s) => s.id === styleId) || ART_STYLES[0];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = 960;
    canvas.height = 600;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const [c0, c1, c2, c3] = activeStyle.palette;
    const bg = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    bg.addColorStop(0, c0);
    bg.addColorStop(1, c1);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    let s = seed + prompt.length * 31;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < 24; i++) {
      ctx.save();
      ctx.globalAlpha = 0.08 + rand() * 0.22;
      ctx.fillStyle = i % 2 === 0 ? c2 : c3;
      ctx.beginPath();
      ctx.arc(rand() * canvas.width, rand() * canvas.height, 28 + rand() * 140, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.strokeStyle = c3;
    ctx.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      ctx.beginPath();
      ctx.moveTo(rand() * canvas.width, rand() * canvas.height);
      ctx.bezierCurveTo(
        rand() * canvas.width,
        rand() * canvas.height,
        rand() * canvas.width,
        rand() * canvas.height,
        rand() * canvas.width,
        rand() * canvas.height
      );
      ctx.stroke();
    }
    ctx.restore();

    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.font = '700 22px sans-serif';
    ctx.fillText(prompt.trim().slice(0, 58), 44, canvas.height - 42);
  }, [activeStyle, prompt, seed]);

  const handleAiPromptEnhance = async () => {
    if (isEnhancing || !prompt.trim()) return;
    setIsEnhancing(true);
    try {
      const res = await serverlessMotherlandAIEngine.generateReply({
        providerId: 'leonardo',
        capabilityMode: 'master',
        message: `Create a vivid 2-sentence artistic visual concept and Bengali summary for this artwork prompt: "${prompt.trim()}"`,
        history: [],
      });
      setAiCaption(res.reply);
      setSeed((prev) => prev + 17);
    } catch {
      setSeed((prev) => prev + 17);
    } finally {
      setIsEnhancing(false);
    }
  };

  const handleDownloadArt = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `motherland-ai-art-${seed}.png`;
    a.click();
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
            <Wand2 className="w-5 h-5 text-rose-400" />
            <span>এআই আর্ট ও ক্রিয়েটিভ স্টুডিও</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            প্রম্পট লিখে স্টাইল বেছে আর্টওয়ার্ক তৈরি করুন
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadArt}
          className="min-h-[40px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs inline-flex items-center gap-1.5"
        >
          <Download className="w-4 h-4" />
          <span>আর্ট ডাউনলোড</span>
        </button>
      </div>

      <div className="bg-white/[0.04] border border-white/10 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {ART_STYLES.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStyleId(st.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                styleId === st.id
                  ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="কী ধরনের আর্ট বানাতে চান লিখুন..."
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#0B0F18] border border-white/15 text-sm text-white outline-none focus:border-amber-400/60"
          />
          <button
            type="button"
            onClick={() => setSeed((s) => s + 1)}
            className="min-h-[42px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 text-xs font-bold inline-flex items-center justify-center gap-1.5"
          >
            <RefreshCw className="w-4 h-4" />
            <span>নতুন রূপ</span>
          </button>
          <button
            type="button"
            onClick={handleAiPromptEnhance}
            disabled={isEnhancing}
            className="min-h-[42px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
          >
            <Sparkles className="w-4 h-4" />
            <span>{isEnhancing ? 'তৈরি হচ্ছে...' : 'AI কনসেপ্ট'}</span>
          </button>
        </div>

        {aiCaption && (
          <div className="px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-200 leading-relaxed">
            {aiCaption}
          </div>
        )}
      </div>

      <div className="bg-[#0B0F18] border border-white/10 rounded-2xl p-4 flex items-center justify-center">
        <canvas
          ref={canvasRef}
          className="max-w-full max-h-[420px] w-auto h-auto rounded-xl border border-white/15 shadow-2xl"
        />
      </div>
    </div>
  );
};
