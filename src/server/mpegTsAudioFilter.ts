// Pure-Node MPEG-TS single-audio-PID selector (ISO/IEC 13818-1 compliant)
// Isolates the chosen language audio elementary stream in multi-audio HLS TS segments
// with recalculated PMT MPEG-2 CRC32 and zero audio/video re-encoding.

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = (i << 24) >>> 0;
    for (let j = 0; j < 8; j++) {
      c = c & 0x80000000 ? ((c << 1) ^ 0x04c11db7) >>> 0 : (c << 1) >>> 0;
    }
    table[i] = c;
  }
  return table;
})();

function mpeg2Crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = ((crc << 8) ^ CRC32_TABLE[((crc >>> 24) ^ data[i]) & 0xff]) >>> 0;
  }
  return crc >>> 0;
}

const AUDIO_STREAM_TYPES = new Set<number>([
  0x03, // MPEG-1 Audio
  0x04, // MPEG-2 Audio
  0x0f, // ISO/IEC 13818-7 ADTS AAC
  0x11, // ISO/IEC 14496-3 LATM AAC
  0x81, // Dolby Digital AC-3
  0x82, // DTS
  0x83, // Dolby TrueHD
  0x84, // Dolby E-AC-3
  0x85, // DTS-HD
  0x86, // DTS-HD Master
  0x87, // ATSC E-AC-3
  0x8a, // DTS Express
]);

const LANG_ALIAS_TO_ISO639_2: Record<string, string[]> = {
  bn: ['ben', 'bng'],
  ben: ['ben', 'bng'],
  bng: ['ben', 'bng'],
  bengali: ['ben', 'bng'],
  bangla: ['ben', 'bng'],
  hi: ['hin'],
  hin: ['hin'],
  hindi: ['hin'],
  en: ['eng'],
  eng: ['eng'],
  english: ['eng'],
  ko: ['kor'],
  kor: ['kor'],
  korean: ['kor'],
  ta: ['tam'],
  tam: ['tam'],
  tamil: ['tam'],
  te: ['tel'],
  tel: ['tel'],
  telugu: ['tel'],
  kn: ['kan'],
  kan: ['kan'],
  kannada: ['kan'],
  ml: ['mal'],
  mal: ['mal'],
  malayalam: ['mal'],
  mr: ['mar'],
  mar: ['mar'],
  marathi: ['mar'],
  pa: ['pan'],
  pan: ['pan'],
  punjabi: ['pan'],
  gu: ['guj'],
  guj: ['guj'],
  gujarati: ['guj'],
  ur: ['urd'],
  urd: ['urd'],
  urdu: ['urd'],
  ja: ['jpn'],
  jpn: ['jpn'],
  japanese: ['jpn'],
  zh: ['zho', 'chi', 'cmn'],
  zho: ['zho', 'chi', 'cmn'],
  chi: ['zho', 'chi', 'cmn'],
  chinese: ['zho', 'chi', 'cmn'],
  mandarin: ['zho', 'chi', 'cmn'],
  tr: ['tur'],
  tur: ['tur'],
  turkish: ['tur'],
  id: ['ind'],
  ind: ['ind'],
  indonesian: ['ind'],
  es: ['spa'],
  spa: ['spa'],
  spanish: ['spa'],
  fr: ['fra', 'fre'],
  fra: ['fra', 'fre'],
  fre: ['fra', 'fre'],
  french: ['fra', 'fre'],
  de: ['deu', 'ger'],
  deu: ['deu', 'ger'],
  ger: ['deu', 'ger'],
  german: ['deu', 'ger'],
  ru: ['rus'],
  rus: ['rus'],
  russian: ['rus'],
  ar: ['ara'],
  ara: ['ara'],
  arabic: ['ara'],
  th: ['tha'],
  tha: ['tha'],
  thai: ['tha'],
  vi: ['vie'],
  vie: ['vie'],
  vietnamese: ['vie'],
  pt: ['por'],
  por: ['por'],
  portuguese: ['por'],
};

function expandIsoTargets(rawLang?: string): string[] {
  const clean = String(rawLang || '').trim().toLowerCase();
  if (!clean) return [];
  const mapped = LANG_ALIAS_TO_ISO639_2[clean];
  if (mapped) return mapped;
  for (const [k, codes] of Object.entries(LANG_ALIAS_TO_ISO639_2)) {
    if (clean.includes(k)) return codes;
  }
  return clean.length === 3 ? [clean] : [];
}

function getPayloadOffset(buf: Buffer, pktOffset: number): number {
  const afc = (buf[pktOffset + 3] >> 4) & 0x03;
  if (afc === 0 || afc === 2) return -1;
  if (afc === 1) return pktOffset + 4;
  // afc === 3: adaptation field followed by payload
  const afLen = buf[pktOffset + 4];
  const p = pktOffset + 5 + afLen;
  return p < pktOffset + 188 ? p : -1;
}

function extractIso639FromDescriptors(desc: Uint8Array): string {
  for (let i = 0; i + 2 <= desc.length; ) {
    const tag = desc[i];
    const dlen = desc[i + 1];
    if (i + 2 + dlen > desc.length) break;
    if (tag === 0x0a && dlen >= 3) {
      return Buffer.from(desc.subarray(i + 2, i + 5)).toString('ascii').toLowerCase();
    }
    i += 2 + dlen;
  }
  return '';
}

function isSubtitlePrivateDescriptor(desc: Uint8Array): boolean {
  for (let i = 0; i + 2 <= desc.length; ) {
    const tag = desc[i];
    const dlen = desc[i + 1];
    if (i + 2 + dlen > desc.length) break;
    if (tag === 0x56 || tag === 0x59) return true; // Teletext / DVB Subtitle
    i += 2 + dlen;
  }
  return false;
}

export function filterMpegTsAudioTrack(
  buf: Buffer,
  options: { audioIdx?: number; audioLang?: string }
): Buffer {
  const hasIdx = typeof options.audioIdx === 'number' && Number.isFinite(options.audioIdx) && options.audioIdx >= 0;
  const isoTargets = expandIsoTargets(options.audioLang);
  if (!hasIdx && isoTargets.length === 0) return buf;
  if (buf.length < 376) return buf;

  const firstSync = buf.indexOf(0x47);
  if (firstSync < 0 || firstSync + 188 >= buf.length || buf[firstSync + 188] !== 0x47) {
    return buf;
  }

  // Pass 1: Discover PAT -> pmtPid and parse PMT elementary streams
  let pmtPid = -1;
  let pmtHeaderPrefix: Buffer | null = null;
  let esEntries: Array<{
    pid: number;
    isAudio: boolean;
    isoLang: string;
    raw: Buffer;
  }> = [];

  for (let off = firstSync; off + 188 <= buf.length; off += 188) {
    if (buf[off] !== 0x47) continue;
    const pid = ((buf[off + 1] & 0x1f) << 8) | buf[off + 2];
    const pusi = (buf[off + 1] & 0x40) !== 0;
    if (!pusi) continue;

    const payloadStart = getPayloadOffset(buf, off);
    if (payloadStart < 0 || payloadStart >= off + 188) continue;

    if (pid === 0 && pmtPid === -1) {
      const ptr = buf[payloadStart];
      const sec = payloadStart + 1 + ptr;
      if (sec + 12 > off + 188 || buf[sec] !== 0x00) continue;
      const secLen = ((buf[sec + 1] & 0x0f) << 8) | buf[sec + 2];
      const secEnd = Math.min(off + 188, sec + 3 + secLen - 4);
      for (let q = sec + 8; q + 4 <= secEnd; q += 4) {
        const progNum = (buf[q] << 8) | buf[q + 1];
        const candidatePid = ((buf[q + 2] & 0x1f) << 8) | buf[q + 3];
        if (progNum !== 0) {
          pmtPid = candidatePid;
          break;
        }
      }
      continue;
    }

    if (pmtPid !== -1 && pid === pmtPid && !pmtHeaderPrefix) {
      const ptr = buf[payloadStart];
      const sec = payloadStart + 1 + ptr;
      if (sec + 16 > off + 188 || buf[sec] !== 0x02) continue;
      const secLen = ((buf[sec + 1] & 0x0f) << 8) | buf[sec + 2];
      if (sec + 3 + secLen > off + 188) {
        // Multi-packet PMT; abort filtering safely rather than truncating
        return buf;
      }
      const pil = ((buf[sec + 10] & 0x0f) << 8) | buf[sec + 11];
      if (sec + 12 + pil > off + 188) return buf;

      pmtHeaderPrefix = Buffer.from(buf.subarray(sec, sec + 12 + pil));
      const secEnd = sec + 3 + secLen - 4;
      const parsedEntries: typeof esEntries = [];
      let q = sec + 12 + pil;
      while (q + 5 <= secEnd) {
        const streamType = buf[q];
        const esPid = ((buf[q + 1] & 0x1f) << 8) | buf[q + 2];
        const esInfoLen = ((buf[q + 3] & 0x0f) << 8) | buf[q + 4];
        if (q + 5 + esInfoLen > secEnd) break;
        const desc = buf.subarray(q + 5, q + 5 + esInfoLen);
        const isoLang = extractIso639FromDescriptors(desc);
        const isAudio =
          AUDIO_STREAM_TYPES.has(streamType) ||
          (streamType === 0x06 && Boolean(isoLang) && !isSubtitlePrivateDescriptor(desc));
        parsedEntries.push({
          pid: esPid,
          isAudio,
          isoLang,
          raw: Buffer.from(buf.subarray(q, q + 5 + esInfoLen)),
        });
        q += 5 + esInfoLen;
      }
      esEntries = parsedEntries;
      break;
    }
  }

  if (!pmtHeaderPrefix || pmtPid === -1) return buf;

  const audioEntries = esEntries.filter((e) => e.isAudio);
  if (audioEntries.length <= 1) return buf;

  // Choose the exact requested audio track (ISO language tag match first, index fallback)
  let keptAudio =
    isoTargets.length > 0
      ? audioEntries.find((a) => isoTargets.includes(a.isoLang))
      : undefined;

  if (!keptAudio && hasIdx) {
    const clamped = Math.max(0, Math.min(audioEntries.length - 1, Math.floor(options.audioIdx!)));
    keptAudio = audioEntries[clamped];
  }
  if (!keptAudio) return buf;

  const droppedAudioPids = new Set<number>(
    audioEntries.filter((a) => a.pid !== keptAudio!.pid).map((a) => a.pid)
  );
  if (droppedAudioPids.size === 0) return buf;

  // Build new PMT section (non-audio ES entries + single kept audio ES entry)
  const keptEsParts = esEntries
    .filter((e) => !e.isAudio || e.pid === keptAudio!.pid)
    .map((e) => e.raw);
  const keptEsLen = keptEsParts.reduce((acc, p) => acc + p.length, 0);
  const newSecLen = 9 + (pmtHeaderPrefix.length - 12) + keptEsLen + 4;
  const newSecNoCrc = Buffer.allocUnsafe(3 + newSecLen - 4);
  pmtHeaderPrefix.copy(newSecNoCrc, 0);
  newSecNoCrc[1] = (newSecNoCrc[1] & 0xf0) | ((newSecLen >> 8) & 0x0f);
  newSecNoCrc[2] = newSecLen & 0xff;
  let w = pmtHeaderPrefix.length;
  for (const part of keptEsParts) {
    part.copy(newSecNoCrc, w);
    w += part.length;
  }
  const crc = mpeg2Crc32(newSecNoCrc);
  const crcBuf = Buffer.allocUnsafe(4);
  crcBuf.writeUInt32BE(crc, 0);
  const fullNewPmtSec = Buffer.concat([newSecNoCrc, crcBuf]);

  // Pass 2: Emit filtered packets preserving exact 188-byte alignment & PCR continuity
  const outChunks: Buffer[] = [];
  if (firstSync > 0) {
    outChunks.push(buf.subarray(0, firstSync));
  }

  for (let off = firstSync; off + 188 <= buf.length; off += 188) {
    if (buf[off] !== 0x47) continue;
    const pid = ((buf[off + 1] & 0x1f) << 8) | buf[off + 2];
    if (droppedAudioPids.has(pid)) {
      continue;
    }
    if (pid === pmtPid && (buf[off + 1] & 0x40) !== 0) {
      const payloadStart = getPayloadOffset(buf, off);
      const relPayloadStart = payloadStart - off;
      if (payloadStart >= 0 && relPayloadStart + 1 + fullNewPmtSec.length <= 188) {
        const pktCopy = Buffer.from(buf.subarray(off, off + 188));
        pktCopy[relPayloadStart] = 0x00; // pointer_field = 0
        fullNewPmtSec.copy(pktCopy, relPayloadStart + 1);
        pktCopy.fill(0xff, relPayloadStart + 1 + fullNewPmtSec.length, 188);
        outChunks.push(pktCopy);
        continue;
      }
    }
    outChunks.push(buf.subarray(off, off + 188));
  }

  return Buffer.concat(outChunks);
}
