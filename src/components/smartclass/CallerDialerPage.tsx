import React from 'react';
import { PhoneCall, ShieldAlert, X, GraduationCap, BookOpen } from 'lucide-react';
import madamSmartClassLogo from '../../assets/images/madam_smartclass_logo_1798094423676.jpg';
import {
  CLASS_LEVEL_OPTIONS,
  CLASSROOM_SUBJECTS,
  TEACHER_PERSONAS,
  type ClassLevelId,
  type TeacherPersonaId,
} from '../../data/smartclassCurriculum';

import { DRESS_COLOR_PRESETS } from './VideoCallChatDrawer';

interface CallerDialerPageProps {
  personaId: TeacherPersonaId;
  classLevel: ClassLevelId;
  subject: string;
  strictMode: boolean;
  outfitColor: number;
  isJoining?: boolean;
  onChangePersona: (id: TeacherPersonaId) => void;
  onChangeClassLevel: (lvl: ClassLevelId) => void;
  onChangeSubject: (subject: string) => void;
  onToggleStrictMode: (strict: boolean) => void;
  onChangeOutfitColor: (hex: number) => void;
  onJoinCall: () => void;
  onClose?: () => void;
}

export const CallerDialerPage: React.FC<CallerDialerPageProps> = ({
  personaId,
  classLevel,
  subject,
  strictMode,
  outfitColor,
  isJoining = false,
  onChangePersona,
  onChangeClassLevel,
  onChangeSubject,
  onToggleStrictMode,
  onChangeOutfitColor,
  onJoinCall,
  onClose,
}) => {
  const activePersona = TEACHER_PERSONAS.find((p) => p.id === personaId) || TEACHER_PERSONAS[0];

  return (
    <div className="absolute inset-0 z-[120] bg-[#070b14] text-slate-100 flex flex-col overflow-hidden">
      {/* Compact Classroom Header */}
      <div className="h-10 px-3 sm:px-4 border-b border-slate-800/80 bg-slate-950/80 backdrop-blur flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <img
            src={madamSmartClassLogo}
            alt="Madam SmartClass 3D"
            className="w-6 h-6 rounded-md object-cover border border-cyan-400/40 shrink-0"
          />
          <span className="font-bold text-xs sm:text-sm tracking-tight text-white truncate">
            Madam SmartClass 3D
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-medium shrink-0">
            Live Video Call
          </span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white transition"
            title="ফিরে যান"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Main Video-Call Dialer Card sized to fit 390px landscape height without overflow */}
      <div className="flex-1 min-h-0 overflow-y-auto px-2.5 py-2 sm:p-4 flex justify-center">
        <div className="my-auto w-full max-w-4xl grid grid-cols-12 gap-2.5 sm:gap-4 bg-slate-900/90 border border-slate-800 rounded-2xl p-2.5 sm:p-4 shadow-2xl">
          {/* Left Column: Calling Card + Persona Selector */}
          <div className="col-span-5 flex flex-col gap-2 min-w-0">
            <div className="rounded-xl border border-slate-700/80 bg-gradient-to-b from-slate-950 to-slate-900 p-2 flex items-center gap-2.5">
              <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-lg overflow-hidden border border-cyan-400/50 shrink-0">
                <img
                  src={madamSmartClassLogo}
                  alt={activePersona.name}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <div className="text-[9px] font-semibold uppercase tracking-wider text-emerald-400 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  3D Call
                </div>
                <h2 className="text-xs sm:text-base font-bold text-white truncate">{activePersona.name}</h2>
                <p className="text-[10px] text-cyan-300 truncate">{activePersona.title}</p>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-semibold text-slate-300 block">
                শিক্ষিকা নির্বাচন করুন
              </label>
              <div className="grid grid-cols-1 gap-1">
                {TEACHER_PERSONAS.map((persona) => {
                  const selected = persona.id === personaId;
                  return (
                    <button
                      key={persona.id}
                      type="button"
                      onClick={() => onChangePersona(persona.id)}
                      className={`text-left px-2 py-1.5 rounded-lg border transition flex items-center justify-between gap-1.5 ${
                        selected
                          ? 'bg-cyan-500/15 border-cyan-400 text-white shadow-sm'
                          : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold truncate">{persona.name}</div>
                        <div className="text-[9px] text-slate-400 truncate">{persona.specialty}</div>
                      </div>
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: persona.accentHex }}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Column: Class Level, Subject, Strict Mode & Join Button */}
          <div className="col-span-7 flex flex-col justify-between gap-2 min-w-0">
            <div className="space-y-2">
              <div>
                <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-300 mb-1">
                  <GraduationCap className="w-3 h-3 text-cyan-400" />
                  শ্রেণি (Class Level)
                </label>
                <div className="grid grid-cols-3 gap-1">
                  {CLASS_LEVEL_OPTIONS.map((opt) => {
                    const active = opt.id === classLevel;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeClassLevel(opt.id)}
                        className={`px-1.5 py-1 rounded-md border text-[10px] font-medium text-left transition ${
                          active
                            ? 'bg-cyan-600/25 border-cyan-400 text-white'
                            : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        <div className="font-semibold truncate">{opt.shortLabel}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 items-end">
                <div>
                  <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-300 mb-1">
                    <BookOpen className="w-3 h-3 text-emerald-400" />
                    বিষয় (Subject)
                  </label>
                  <select
                    value={subject}
                    onChange={(e) => onChangeSubject(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1.5 text-[11px] text-white focus:outline-none focus:border-cyan-400"
                  >
                    {CLASSROOM_SUBJECTS.map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Strict Mode Toggle */}
                <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/70 border border-slate-800 px-2.5 py-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <ShieldAlert
                      className={`w-3.5 h-3.5 shrink-0 ${
                        strictMode ? 'text-rose-400' : 'text-slate-400'
                      }`}
                    />
                    <span className="text-[10px] font-semibold text-white truncate">
                      Strict Mode
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleStrictMode(!strictMode)}
                    className={`w-9 h-4.5 rounded-full transition p-0.5 shrink-0 ${
                      strictMode ? 'bg-rose-500' : 'bg-slate-700'
                    }`}
                  >
                    <div
                      className={`w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                        strictMode ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Quick Dress Color Swatches */}
              <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/60 border border-slate-800/80 px-2.5 py-1.5">
                <span className="text-[10px] font-semibold text-slate-300 shrink-0">ড্রেস কালার:</span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {DRESS_COLOR_PRESETS.slice(0, 6).map((preset) => {
                    const active = outfitColor === preset.hex;
                    return (
                      <button
                        key={preset.hex}
                        type="button"
                        onClick={() => onChangeOutfitColor(preset.hex)}
                        title={preset.name}
                        className={`w-4 h-4 rounded-full border transition ${
                          active ? 'scale-125 border-cyan-300 ring-2 ring-cyan-400/50' : 'border-white/30 opacity-85 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: preset.css }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Join Call Action */}
            <button
              type="button"
              data-testid="smartclass-join-call-btn"
              disabled={isJoining}
              onClick={onJoinCall}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 hover:brightness-110 text-slate-950 font-bold text-xs sm:text-sm shadow-[0_0_24px_rgba(16,185,129,0.4)] flex items-center justify-center gap-2 transition disabled:opacity-60 cursor-pointer shrink-0"
            >
              <PhoneCall className="w-4 h-4" />
              {isJoining ? 'ক্লাসরুমে সংযোগ হচ্ছে...' : 'কল ধরুন / Join Class'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
