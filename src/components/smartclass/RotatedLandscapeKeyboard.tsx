import React, { useState } from 'react';
import { Delete, CornerDownLeft, RotateCw, X } from 'lucide-react';

interface RotatedLandscapeKeyboardProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (text: string) => void;
}

const EN_ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm', '?', '='],
];

const BN_ROWS = [
  ['অ', 'আ', 'ই', 'উ', 'এ', 'ক', 'খ', 'গ', 'চ', 'জ'],
  ['ত', 'থ', 'দ', 'ন', 'প', 'ফ', 'ব', 'ভ', 'ম', 'য'],
  ['র', 'ল', 'শ', 'স', 'হ', 'া', 'ি', 'ু', 'ে', 'ো'],
];

export const RotatedLandscapeKeyboard: React.FC<RotatedLandscapeKeyboardProps> = ({
  open,
  onClose,
  onSubmit,
}) => {
  const [text, setText] = useState('');
  const [lang, setLang] = useState<'bn' | 'en'>('bn');
  const [rotated, setRotated] = useState(false);

  if (!open) return null;

  const rows = lang === 'bn' ? BN_ROWS : EN_ROWS;

  const handleSend = () => {
    const clean = text.trim();
    if (!clean) return;
    onSubmit(clean);
    setText('');
    onClose();
  };

  return (
    <div className="absolute inset-0 z-[140] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div
        className={`w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-2xl p-3 sm:p-4 shadow-2xl transition-transform ${
          rotated ? 'rotate-180' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'bn' ? 'en' : 'bn'))}
              className="px-2.5 py-1 rounded-lg bg-cyan-500/20 border border-cyan-500/40 text-cyan-200 text-xs font-semibold"
            >
              {lang === 'bn' ? 'বাংলা কিবোর্ড' : 'EN Keyboard'}
            </button>
            <button
              type="button"
              onClick={() => setRotated((r) => !r)}
              className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
              title="Rotate Layout"
            >
              <RotateCw className="w-4 h-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="বোর্ডে প্রশ্ন বা সার্চ লিখুন..."
          className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white mb-2.5 focus:outline-none focus:border-cyan-400"
        />

        <div className="space-y-1.5 select-none">
          {rows.map((row, idx) => (
            <div key={idx} className="flex justify-center gap-1">
              {row.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setText((prev) => prev + ch)}
                  className="flex-1 min-w-[26px] py-2 rounded-lg bg-slate-800 hover:bg-slate-700 active:bg-cyan-600 text-sm font-medium text-white transition"
                >
                  {ch}
                </button>
              ))}
            </div>
          ))}
          <div className="flex gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => setText((prev) => prev + ' ')}
              className="flex-1 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
            >
              Space
            </button>
            <button
              type="button"
              onClick={() => setText((prev) => prev.slice(0, -1))}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center"
            >
              <Delete className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleSend}
              className="px-5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5"
            >
              <CornerDownLeft className="w-4 h-4" />
              Send
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
