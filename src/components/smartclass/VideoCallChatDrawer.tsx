import React, { useRef, useState } from 'react';
import {
  Send,
  Upload,
  X,
  BookOpen,
  Sparkles,
  Keyboard,
  ShieldAlert,
  Box,
} from 'lucide-react';
import {
  CLASS_LEVEL_OPTIONS,
  CLASSROOM_SUBJECTS,
  QUICK_STUDY_TOPICS,
  TEACHER_PERSONAS,
  type ClassLevelId,
  type TeacherPersonaId,
} from '../../data/smartclassCurriculum';
import type { ClassroomTranscriptItem } from '../../smartclass/types';

export const DRESS_COLOR_PRESETS = [
  { name: 'মেরুন (Maroon)', hex: 0x7c1d3d, css: '#7c1d3d' },
  { name: 'লাল (Crimson)', hex: 0xb91c1c, css: '#b91c1c' },
  { name: 'গোলাপী (Rose)', hex: 0xbe185d, css: '#be185d' },
  { name: 'সবুজ (Emerald)', hex: 0x0f5e59, css: '#0f5e59' },
  { name: 'নীল (Royal)', hex: 0x1d4ed8, css: '#1d4ed8' },
  { name: 'বেগুনি (Indigo)', hex: 0x4338ca, css: '#4338ca' },
  { name: 'সোনালি (Amber)', hex: 0xb45309, css: '#b45309' },
  { name: 'কালো (Slate)', hex: 0x334155, css: '#334155' },
];

interface VideoCallChatDrawerProps {
  open: boolean;
  onClose: () => void;
  transcripts: ClassroomTranscriptItem[];
  personaId: TeacherPersonaId;
  classLevel: ClassLevelId;
  subject: string;
  strictMode: boolean;
  outfitColor: number;
  youtubeApiKey?: string;
  onSendMessage: (text: string) => void;
  onUploadAvatarGlb: (file: File) => void;
  onChangePersona: (id: TeacherPersonaId) => void;
  onChangeClassLevel: (lvl: ClassLevelId) => void;
  onChangeSubject: (subject: string) => void;
  onToggleStrictMode: (strict: boolean) => void;
  onChangeOutfitColor: (hex: number) => void;
  onChangeYoutubeApiKey?: (key: string) => void;
  onOpenLandscapeKeyboard: () => void;
}

export const VideoCallChatDrawer: React.FC<VideoCallChatDrawerProps> = ({
  open,
  onClose,
  transcripts,
  personaId,
  classLevel,
  subject,
  strictMode,
  outfitColor,
  onSendMessage,
  onUploadAvatarGlb,
  onChangePersona,
  onChangeClassLevel,
  onChangeSubject,
  onToggleStrictMode,
  onChangeOutfitColor,
  onOpenLandscapeKeyboard,
}) => {
  const [draft, setDraft] = useState('');
  const [tab, setTab] = useState<'chat' | 'topics' | 'settings'>('chat');
  const glbInputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const submitDraft = (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    onSendMessage(clean);
    setDraft('');
  };

  return (
    <div className="absolute inset-y-0 right-0 z-[135] w-full max-w-md bg-slate-950/95 backdrop-blur-xl border-l border-slate-800 text-slate-100 flex flex-col shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-cyan-400" />
          <span className="font-semibold text-sm text-white">ক্লাসরুম চ্যাট ও সেটিংস</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat drawer"
          className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-3 border-b border-slate-800 bg-slate-900/50 text-xs font-medium">
        <button
          type="button"
          onClick={() => setTab('chat')}
          className={`py-2.5 border-b-2 transition ${
            tab === 'chat' ? 'border-cyan-400 text-cyan-300' : 'border-transparent text-slate-400'
          }`}
        >
          লাইভ চ্যাট ({transcripts.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('topics')}
          className={`py-2.5 border-b-2 transition ${
            tab === 'topics' ? 'border-emerald-400 text-emerald-300' : 'border-transparent text-slate-400'
          }`}
        >
          দ্রুত টপিক
        </button>
        <button
          type="button"
          onClick={() => setTab('settings')}
          className={`py-2.5 border-b-2 transition ${
            tab === 'settings' ? 'border-amber-400 text-amber-300' : 'border-transparent text-slate-400'
          }`}
        >
          ক্লাস ও 3D মডেল
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {tab === 'chat' && (
          <>
            {transcripts.length === 0 ? (
              <div className="text-center text-xs text-slate-400 py-10">
                ম্যাডামের সাথে কথা বলুন অথবা নিচে প্রশ্ন লিখুন — সাথে সাথেই বোর্ডে সমাধান আসবে।
              </div>
            ) : (
              transcripts.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-xl px-3 py-2 text-xs leading-relaxed border ${
                    item.sender === 'student'
                      ? 'bg-cyan-500/15 border-cyan-500/30 text-cyan-50 ml-8'
                      : item.sender === 'madam'
                        ? 'bg-slate-900 border-slate-700 text-slate-100 mr-6'
                        : 'bg-slate-900/50 border-slate-800 text-slate-400 text-center'
                  }`}
                >
                  <div className="text-[10px] font-semibold opacity-70 mb-0.5">
                    {item.sender === 'student' ? 'আপনি' : item.sender === 'madam' ? 'ম্যাডাম' : 'ক্লাস'}
                  </div>
                  <div className="whitespace-pre-wrap">{item.text}</div>
                </div>
              ))
            )}
          </>
        )}

        {tab === 'topics' && (
          <div className="space-y-2.5">
            {QUICK_STUDY_TOPICS.map((topic) => (
              <button
                key={topic.title}
                type="button"
                onClick={() => {
                  onSendMessage(topic.prompt);
                  setTab('chat');
                }}
                className="w-full text-left p-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 transition"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
                  <BookOpen className="w-3.5 h-3.5" />
                  {topic.title}
                </div>
                <p className="text-[11px] text-slate-400 mt-1">{topic.subject}</p>
              </button>
            ))}
          </div>
        )}

        {tab === 'settings' && (
          <div className="space-y-4 text-xs">
            <div>
              <label className="font-semibold text-slate-300 block mb-1.5">শিক্ষিকা (Persona)</label>
              <select
                value={personaId}
                onChange={(e) => onChangePersona(e.target.value as TeacherPersonaId)}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-white"
              >
                {TEACHER_PERSONAS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {p.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-semibold text-slate-300 block mb-1.5">শ্রেণি (Class Level)</label>
              <select
                value={classLevel}
                onChange={(e) => onChangeClassLevel(e.target.value as ClassLevelId)}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-white"
              >
                {CLASS_LEVEL_OPTIONS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-semibold text-slate-300 block mb-1.5">বিষয় (Subject)</label>
              <select
                value={subject}
                onChange={(e) => onChangeSubject(e.target.value)}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-white"
              >
                {CLASSROOM_SUBJECTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-900 border border-slate-800">
              <div className="flex items-center gap-2">
                <ShieldAlert className={`w-4 h-4 ${strictMode ? 'text-rose-400' : 'text-slate-400'}`} />
                <span>কড়া শাসন মুড (Strict Mode)</span>
              </div>
              <button
                type="button"
                onClick={() => onToggleStrictMode(!strictMode)}
                className={`w-10 h-5 rounded-full p-0.5 transition ${
                  strictMode ? 'bg-rose-500' : 'bg-slate-700'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white transition-transform ${
                    strictMode ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div>
              <label className="font-semibold text-slate-300 block mb-2">ম্যাডামের ড্রেস কালার (Dress Color)</label>
              <div className="grid grid-cols-4 gap-2">
                {DRESS_COLOR_PRESETS.map((preset) => {
                  const active = outfitColor === preset.hex;
                  return (
                    <button
                      key={preset.hex}
                      type="button"
                      onClick={() => onChangeOutfitColor(preset.hex)}
                      className={`p-1.5 rounded-lg border text-[10px] flex flex-col items-center gap-1 transition ${
                        active
                          ? 'bg-slate-800 border-cyan-400 text-white shadow'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-600'
                      }`}
                    >
                      <span
                        className="w-5 h-5 rounded-full border border-white/30 shadow-inner"
                        style={{ backgroundColor: preset.css }}
                      />
                      <span className="truncate w-full text-center">{preset.name.split(' ')[0]}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-1">
              <label className="flex items-center gap-1.5 font-semibold text-slate-300 mb-2">
                <Box className="w-4 h-4 text-cyan-400" />
                কাস্টম 3D টিচার `.glb` মডেল আপলোড করুন
              </label>
              <input
                ref={glbInputRef}
                type="file"
                accept=".glb"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onUploadAvatarGlb(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => glbInputRef.current?.click()}
                className="w-full py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-dashed border-cyan-500/50 text-cyan-300 flex items-center justify-center gap-2 transition"
              >
                <Upload className="w-4 h-4" />
                ডিভাইস থেকে `.glb` চরিত্র লোড করুন
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Text Composer */}
      <form onSubmit={submitDraft} className="p-3 border-t border-slate-800 bg-slate-900/80 flex items-center gap-2">
        <button
          type="button"
          onClick={onOpenLandscapeKeyboard}
          className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
          title="বাংলা/ইংরেজি ল্যান্ডস্কেপ কিবোর্ড"
        >
          <Keyboard className="w-4 h-4" />
        </button>
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="ম্যাডামকে লিখিত প্রশ্ন করুন..."
          className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
        />
        <button
          type="submit"
          className="p-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold"
          title="পাঠান"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
