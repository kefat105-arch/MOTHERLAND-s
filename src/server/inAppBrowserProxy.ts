import type { Request, Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import path from 'node:path';
import zlib from 'node:zlib';

const MAX_HTML_BYTES = 3_500_000;
const MAX_ASSET_BYTES = 8_000_000;
const MAX_REDIRECTS = 6;
const REQUEST_TIMEOUT_MS = 10_000;

function isPrivateOrBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrBlockedIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (!clean) return true;
  if (clean === '::1' || clean === '::' || clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) {
    return true;
  }
  const v4Mapped = clean.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (v4Mapped) return isPrivateOrBlockedIpv4(v4Mapped[1]);
  const ver = net.isIP(clean);
  if (ver === 4) return isPrivateOrBlockedIpv4(clean);
  if (ver === 6) return clean.startsWith('fe') || clean.startsWith('ff');
  return true;
}

export async function validateSafePublicHttpUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('UNSUPPORTED_SCHEME');
  }
  if (parsed.username || parsed.password) {
    throw new Error('CREDENTIALS_NOT_ALLOWED');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    throw new Error('BLOCKED_INTERNAL_HOST');
  }
  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) throw new Error('BLOCKED_PRIVATE_IP');
    return parsed;
  }
  const records = await dns.promises.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error('DNS_RESOLUTION_FAILED');
  }
  for (const rec of records) {
    if (isPrivateOrBlockedIp(rec.address)) {
      throw new Error('BLOCKED_PRIVATE_DNS_TARGET');
    }
  }
  return parsed;
}

function escapeHtmlAttr(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function decodeCompressedBody(raw: Buffer, contentEncoding: string): Buffer {
  const enc = contentEncoding.toLowerCase();
  try {
    if (enc.includes('br')) return zlib.brotliDecompressSync(raw);
    if (enc.includes('gzip')) return zlib.gunzipSync(raw);
    if (enc.includes('deflate')) return zlib.inflateSync(raw);
  } catch {
    // Fall back to raw buffer if upstream mislabeled encoding
  }
  return raw;
}

function buildHeadersForTarget(parsed: URL): Record<string, string> {
  const host = parsed.hostname.toLowerCase();
  if (host.includes('wikipedia.org') || host.includes('wikimedia.org')) {
    return {
      'User-Agent': 'MotherlandBrowser/1.0 (https://motherland.app)',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'bn-BD,bn;q=0.9,en-US;q=0.8,en;q=0.7',
      'Accept-Encoding': 'gzip, deflate, br',
    };
  }

  if (
    host.includes('hdslb.com') ||
    host.includes('fbcdn.net') ||
    host.includes('cdninstagram.com') ||
    host.includes('bilivideo.')
  ) {
    const ref = host.includes('hdslb.com') || host.includes('bilivideo.')
      ? 'https://www.bilibili.com/'
      : host.includes('fbcdn.net')
      ? 'https://www.facebook.com/'
      : 'https://www.instagram.com/';
    return {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Referer: ref,
      Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept-Encoding': 'gzip, deflate, br',
      'Sec-Fetch-Dest': 'image',
      'Sec-Fetch-Mode': 'no-cors',
      'Sec-Fetch-Site': 'cross-site',
    };
  }

  // Desktop Chrome profile with Sec-Fetch headers prevents Facebook WAP "Error Facebook" and enables Instagram/Bilibili/YouTube desktop shells
  if (
    host.includes('facebook.com') ||
    host.includes('instagram.com') ||
    host.includes('youtube.com') ||
    host.includes('bilibili.com')
  ) {
    const hdrs: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'bn-BD,bn;q=0.9,en-US;q=0.8,en;q=0.7',
      'Accept-Encoding': 'gzip, deflate, br',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'none',
      'Sec-Fetch-User': '?1',
      'Upgrade-Insecure-Requests': '1',
    };
    if (host.includes('bilibili.com')) {
      hdrs.Referer = 'https://www.bilibili.com/';
    }
    return hdrs;
  }

  if (host.includes('tiktokcdn')) {
    return {
      'User-Agent':
        'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
      Referer: 'https://www.tiktok.com/',
      Accept: '*/*',
      'Accept-Encoding': 'gzip, deflate, br',
    };
  }

  return {
    'User-Agent':
      'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'bn-BD,bn;q=0.9,en-US;q=0.8,en;q=0.7',
    'Accept-Encoding': 'gzip, deflate, br',
  };
}

function buildBlockedNoticeHtml(targetUrl: string, statusCode: number, reasonText: string): string {
  const safeUrl = escapeHtmlAttr(targetUrl);
  let domain = targetUrl;
  try {
    domain = new URL(targetUrl).hostname;
  } catch {
    // ignore
  }
  const safeDomain = escapeHtmlAttr(domain);

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeDomain}</title>
  <style>
    body{margin:0;min-height:100vh;background:#080B12;color:#E2E8F0;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box}
    .card{max-width:480px;width:100%;background:#0F1522;border:1px solid rgba(255,255,255,0.12);border-radius:20px;padding:24px;text-align:center}
    .badge{display:inline-block;padding:5px 12px;border-radius:999px;background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.35);color:#FCD34D;font-size:12px;font-weight:700;margin-bottom:14px}
    h1{margin:0 0 8px;font-size:19px;color:#fff}
    p{margin:0 0 18px;font-size:13px;line-height:1.65;color:#94A3B8}
    .actions{display:flex;flex-direction:column;gap:10px}
    .btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:12px 20px;border-radius:12px;background:#FBBF24;color:#090D16;font-weight:800;font-size:13px;text-decoration:none;border:none;cursor:pointer}
    .btn-ext{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:12px 20px;border-radius:12px;background:rgba(16,185,129,0.16);color:#A7F3D0;font-weight:800;font-size:13px;border:1px solid rgba(16,185,129,0.4);cursor:pointer}
    .btn-sec{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:11px 20px;border-radius:12px;background:rgba(255,255,255,0.08);color:#F8FAFC;font-weight:700;font-size:13px;border:1px solid rgba(255,255,255,0.12);cursor:pointer}
    .code{font-family:monospace;font-size:11px;color:#64748B;margin-top:14px;word-break:break-all}
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">নিরাপত্তা যাচাই / Security Check (${statusCode})</div>
    <h1>${safeDomain}</h1>
    <p>${escapeHtmlAttr(reasonText)}</p>
    <div class="actions">
      <button type="button" class="btn-ext" onclick="try{window.parent.postMessage({type:'ml-browser-open-extension-setup'},'*')}catch{}">অ্যাপের ভেতরেই চালাতে ডাইরেক্ট মোড (Extension / APK) সেটআপ করুন</button>
      <a class="btn" href="${safeUrl}" target="_blank" rel="noopener noreferrer">মূল ওয়েবসাইটে খুলুন ↗</a>
      <button type="button" class="btn-sec" onclick="try{window.parent.postMessage({type:'ml-browser-open-native-ai'},'*')}catch{}">MOTHERLAND AI ব্যবহার করুন</button>
    </div>
    <div class="code">${safeUrl}</div>
  </div>
  <script>
    try { window.parent.postMessage({ type: 'ml-browser-nav', url: ${JSON.stringify(targetUrl)}, title: ${JSON.stringify(domain)}, blocked: true }, '*'); } catch {}
  </script>
</body>
</html>`;
}

function fetchUrlWithRedirects(
  targetUrl: string,
  method: string,
  maxBytes: number,
  formBody: string | undefined,
  depth = 0
): Promise<{
  finalUrl: string;
  statusCode: number;
  contentType: string;
  body: Buffer;
}> {
  return new Promise((resolve, reject) => {
    if (depth > MAX_REDIRECTS) {
      return reject(new Error('TOO_MANY_REDIRECTS'));
    }

    validateSafePublicHttpUrl(targetUrl)
      .then((parsed) => {
        const transport = parsed.protocol === 'https:' ? https : http;
        const headers = buildHeadersForTarget(parsed);
        if (method === 'POST' && formBody !== undefined) {
          headers['Content-Type'] = 'application/x-www-form-urlencoded';
          headers['Content-Length'] = String(Buffer.byteLength(formBody));
        }

        const req = transport.request(
          parsed,
          {
            method,
            headers,
            maxHeaderSize: 131072,
            timeout: REQUEST_TIMEOUT_MS,
          },
          (upstreamRes) => {
            const code = Number(upstreamRes.statusCode || 200);
            const loc = upstreamRes.headers.location;
            if (code >= 300 && code < 400 && loc) {
              upstreamRes.resume();
              try {
                const nextUrl = new URL(loc, parsed).toString();
                return resolve(fetchUrlWithRedirects(nextUrl, 'GET', maxBytes, undefined, depth + 1));
              } catch (e) {
                return reject(e);
              }
            }

            const chunks: Buffer[] = [];
            let total = 0;
            upstreamRes.on('data', (chunk: Buffer) => {
              total += chunk.length;
              if (total <= maxBytes) {
                chunks.push(chunk);
              } else {
                upstreamRes.destroy();
              }
            });
            upstreamRes.on('end', () => {
              const rawBuf = Buffer.concat(chunks);
              const enc = String(upstreamRes.headers['content-encoding'] || '');
              resolve({
                finalUrl: parsed.toString(),
                statusCode: code,
                contentType: String(upstreamRes.headers['content-type'] || 'application/octet-stream'),
                body: decodeCompressedBody(rawBuf, enc),
              });
            });
            upstreamRes.on('error', reject);
          }
        );

        req.on('timeout', () => {
          req.destroy(new Error('UPSTREAM_TIMEOUT'));
        });
        req.on('error', reject);
        if (method === 'POST' && formBody !== undefined) {
          req.write(formBody);
        }
        req.end();
      })
      .catch(reject);
  });
}

function injectInAppBrowserBridge(html: string, finalUrl: string, serverOrigin: string): string {
  const parsed = new URL(finalUrl);
  const baseDir = `${parsed.origin}${parsed.pathname.replace(/[^/]*$/, '')}`;
  const clean = html
    .replace(/<meta[^>]+http-equiv=["']?(?:Content-Security-Policy|X-Frame-Options)["']?[^>]*>/gi, '')
    // Allow proxied module scripts/stylesheets inside opaque sandbox without CORS/SRI rejection
    .replace(/\s(?:crossorigin|integrity)=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  const bridgeTag = `
<base href="${escapeHtmlAttr(baseDir)}" />
<script>
(function(){
  var CURRENT_URL = ${JSON.stringify(finalUrl)};
  var TARGET_ORIGIN = ${JSON.stringify(parsed.origin)};
  var SERVER_ORIGIN = ${JSON.stringify(serverOrigin)};
  function makeMemStorage(){
    var store = Object.create(null);
    return {
      getItem: function(k){ return Object.prototype.hasOwnProperty.call(store, String(k)) ? store[String(k)] : null; },
      setItem: function(k, v){ store[String(k)] = String(v); },
      removeItem: function(k){ delete store[String(k)]; },
      clear: function(){ store = Object.create(null); },
      key: function(i){ var ks = Object.keys(store); return ks[i] || null; },
      get length(){ return Object.keys(store).length; }
    };
  }
  try { var _t1 = window.localStorage; } catch {
    try { Object.defineProperty(window, 'localStorage', { value: makeMemStorage(), configurable: true }); } catch {}
  }
  try { var _t2 = window.sessionStorage; } catch {
    try { Object.defineProperty(window, 'sessionStorage', { value: makeMemStorage(), configurable: true }); } catch {}
  }
  try { var _t3 = document.cookie; } catch {
    var _memCookie = '';
    try {
      Object.defineProperty(document, 'cookie', {
        get: function(){ return _memCookie; },
        set: function(v){ _memCookie = String(v || ''); },
        configurable: true
      });
    } catch {}
  }
  try {
    var _testIdb = window.indexedDB;
    if (_testIdb && typeof _testIdb.open === 'function') {
      try {
        _testIdb.open('__ml_probe__', 1);
      } catch {
        var fakeIdb = {
          open: function(){
            var req = { result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
            setTimeout(function(){ if (typeof req.onerror === 'function') req.onerror(new Event('error')); }, 0);
            return req;
          },
          deleteDatabase: function(){ return { onsuccess: null, onerror: null }; }
        };
        try { Object.defineProperty(window, 'indexedDB', { value: fakeIdb, configurable: true }); } catch {}
      }
    }
  } catch {}

  function notifyParent(u, t){
    try { window.parent.postMessage({ type: 'ml-browser-nav', url: u, title: t || document.title || u }, '*'); } catch {}
  }

  function routeInsideBrowser(targetUrl, titleHint){
    try {
      var abs = new URL(String(targetUrl), CURRENT_URL).toString();
      if (!/^https?:/i.test(abs)) return;
      notifyParent(abs, titleHint || document.title);
      window.location.href = SERVER_ORIGIN + '/api/browser/view?url=' + encodeURIComponent(abs);
    } catch {}
  }

  try {
    var origPush = history.pushState;
    var origReplace = history.replaceState;
    history.pushState = function(st, ti, u){
      try { return origPush.apply(history, arguments); } catch {
        if (u) { try { notifyParent(new URL(String(u), CURRENT_URL).toString(), ti || document.title); } catch {} }
      }
    };
    history.replaceState = function(st, ti, u){
      try { return origReplace.apply(history, arguments); } catch {
        if (u) { try { notifyParent(new URL(String(u), CURRENT_URL).toString(), ti || document.title); } catch {} }
      }
    };
  } catch {}

  try {
    window.open = function(u){
      if (u) routeInsideBrowser(u);
      return window;
    };
  } catch {}

  if (typeof window.fetch === 'function') {
    var origFetch = window.fetch.bind(window);
    window.fetch = function(input, init){
      try {
        var raw = typeof input === 'string' ? input : (input && input.url ? input.url : '');
        if (raw && !raw.startsWith(SERVER_ORIGIN + '/api/browser/') && !raw.startsWith('data:') && !raw.startsWith('blob:')) {
          var abs = new URL(raw, CURRENT_URL);
          if ((abs.protocol === 'http:' || abs.protocol === 'https:') && abs.origin === TARGET_ORIGIN && (!init || !init.method || String(init.method).toUpperCase() === 'GET')) {
            var proxied = SERVER_ORIGIN + '/api/browser/asset?url=' + encodeURIComponent(abs.toString());
            return origFetch(proxied, init);
          }
        }
      } catch {}
      return origFetch(input, init);
    };
  }

  if (typeof window.XMLHttpRequest === 'function') {
    var origXhrOpen = window.XMLHttpRequest.prototype.open;
    window.XMLHttpRequest.prototype.open = function(method, url){
      try {
        if (typeof url === 'string' && (!method || String(method).toUpperCase() === 'GET') && !url.startsWith(SERVER_ORIGIN + '/api/browser/')) {
          var abs = new URL(url, CURRENT_URL);
          if ((abs.protocol === 'http:' || abs.protocol === 'https:') && abs.origin === TARGET_ORIGIN) {
            arguments[1] = SERVER_ORIGIN + '/api/browser/asset?url=' + encodeURIComponent(abs.toString());
          }
        }
      } catch {}
      return origXhrOpen.apply(this, arguments);
    };
  }

  window.addEventListener('DOMContentLoaded', function(){
    notifyParent(CURRENT_URL, document.title);
  });

  document.addEventListener('click', function(ev){
    var el = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (!el) return;
    var raw = el.getAttribute('href');
    if (!raw || raw.startsWith('#') || /^javascript:/i.test(raw) || /^mailto:/i.test(raw) || /^tel:/i.test(raw)) return;
    try {
      var abs = new URL(raw, CURRENT_URL).toString();
      if (!/^https?:/i.test(abs)) return;
      ev.preventDefault();
      routeInsideBrowser(abs, el.textContent ? el.textContent.trim().slice(0, 60) : abs);
    } catch {}
  }, true);

  document.addEventListener('submit', function(ev){
    var form = ev.target;
    if (!form) return;
    try {
      var actionAttr = form.getAttribute('action') || CURRENT_URL;
      var abs = new URL(actionAttr, CURRENT_URL);
      if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return;
      var method = (form.method || 'GET').toUpperCase();
      if (method === 'GET') {
        ev.preventDefault();
        var fd = new FormData(form);
        fd.forEach(function(v, k){ if (typeof v === 'string') abs.searchParams.set(k, v); });
        routeInsideBrowser(abs.toString(), document.title);
      } else if (method === 'POST') {
        notifyParent(abs.toString(), document.title);
        form.setAttribute('action', SERVER_ORIGIN + '/api/browser/view?url=' + encodeURIComponent(abs.toString()));
        form.removeAttribute('target');
      }
    } catch {}
  }, true);
})();
</script>`;

  if (/<head[^>]*>/i.test(clean)) {
    return clean.replace(/<head[^>]*>/i, (m) => `${m}${bridgeTag}`);
  }
  return `<!DOCTYPE html><html><head>${bridgeTag}</head><body>${clean}</body></html>`;
}

export async function handleInAppBrowserView(req: Request, res: Response): Promise<void> {
  const rawUrl = String(req.query.url || '').trim();
  if (!rawUrl) {
    res.status(400).send(buildBlockedNoticeHtml('https://duckduckgo.com', 400, 'দয়া করে একটি সঠিক ওয়েব ঠিকানা (URL) লিখুন।'));
    return;
  }

  const host = req.get('x-forwarded-host') || req.get('host') || 'localhost:3000';
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  const serverOrigin = `${proto}://${host}`;

  try {
    const method = req.method === 'POST' ? 'POST' : 'GET';
    const formBody =
      method === 'POST' && req.body && typeof req.body === 'object'
        ? new URLSearchParams(req.body as Record<string, string>).toString()
        : undefined;

    const result = await fetchUrlWithRedirects(rawUrl, method, MAX_HTML_BYTES, formBody);
    const ct = result.contentType.toLowerCase();

    res.removeHeader('X-Frame-Options');
    res.removeHeader('Content-Security-Policy');
    res.setHeader('Referrer-Policy', 'no-referrer');

    if (ct.includes('text/html') || ct.includes('application/xhtml+xml')) {
      const htmlText = result.body.toString('utf8');
      const isSecurityChallenge =
        result.statusCode === 403 ||
        result.statusCode === 429 ||
        /challenges\.cloudflare\.com|Just a moment\.\.\.|Attention Required!\s*\|\s*Cloudflare|cf-browser-verification|AwsWafIntegration|token\.awswaf\.com|challenge-platform/i.test(
          htmlText
        );

      if (isSecurityChallenge) {
        res.status(200).type('text/html; charset=utf-8').send(
          buildBlockedNoticeHtml(
            result.finalUrl,
            result.statusCode,
            'এই ওয়েবসাইটটি Cloudflare / WAF নিরাপত্তা যাচাই চালু রেখেছে বলে সাধারণ প্রক্সিতে সরাসরি খোলে না। ডাইরেক্ট মোড (Extension বা Android APK) চালু করলে এটি অ্যাপের ভেতরেই চলবে, অথবা নিচের বাটন থেকে সরাসরি খুলতে পারেন।'
          )
        );
        return;
      }

      const rewritten = injectInAppBrowserBridge(htmlText, result.finalUrl, serverOrigin);
      res.status(200).type('text/html; charset=utf-8').send(rewritten);
      return;
    }

    res.status(result.statusCode).type(result.contentType).send(result.body);
  } catch (err: any) {
    const code = String(err?.message || 'FETCH_ERROR');
    const msg =
      code.startsWith('BLOCKED_') || code === 'UNSUPPORTED_SCHEME' || code === 'CREDENTIALS_NOT_ALLOWED'
        ? 'নিরাপত্তার কারণে এই অভ্যন্তরীণ বা অবৈধ ঠিকানাটি খোলা অনুমোদিত নয়।'
        : 'এই ওয়েবসাইটটি লোড করা যায়নি বা সংযোগে সময় বেশি লেগেছে। ডাইরেক্ট মোড চালু করুন অথবা নিচের বাটন থেকে সরাসরি খুলে দেখুন।';
    res.status(200).type('text/html; charset=utf-8').send(buildBlockedNoticeHtml(rawUrl, 502, msg));
  }
}

export async function handleInAppBrowserAsset(req: Request, res: Response): Promise<void> {
  const rawUrl = String(req.query.url || '').trim();
  if (!rawUrl) {
    res.status(400).end();
    return;
  }
  try {
    const result = await fetchUrlWithRedirects(rawUrl, 'GET', MAX_ASSET_BYTES, undefined);
    res.removeHeader('X-Frame-Options');
    res.removeHeader('Content-Security-Policy');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.status(result.statusCode).type(result.contentType).send(result.body);
  } catch {
    res.status(502).end();
  }
}

export async function handleInAppBrowserSearch(req: Request, res: Response): Promise<void> {
  const q = String(req.query.q || '').trim();
  if (!q) {
    res.json({ items: [] });
    return;
  }

  const items: Array<{ title: string; url: string; snippet: string; source: string }> = [];
  await Promise.allSettled([
    (async () => {
      const isBn = /[\u0980-\u09FF]/.test(q);
      const host = isBn ? 'bn.wikipedia.org' : 'en.wikipedia.org';
      const url = `https://${host}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        q
      )}&srlimit=6&format=json`;
      const r = await fetch(url, {
        headers: { 'User-Agent': 'MotherlandBrowser/1.0 (https://motherland.app)' },
        signal: AbortSignal.timeout(5000),
      });
      if (!r.ok) return;
      const j: any = await r.json();
      for (const h of j?.query?.search || []) {
        const title = String(h?.title || '').trim();
        if (!title) continue;
        items.push({
          title,
          url: `https://${host}/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`,
          snippet: String(h?.snippet || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
          source: 'Wikipedia',
        });
      }
    })(),
    (async () => {
      const r = await fetch(
        `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (!r.ok) return;
      const d: any = await r.json();
      if (d?.AbstractText && d?.AbstractURL) {
        items.unshift({
          title: String(d.Heading || q),
          url: String(d.AbstractURL),
          snippet: String(d.AbstractText),
          source: 'DuckDuckGo',
        });
      }
      for (const t of (d?.RelatedTopics || []).slice(0, 5)) {
        if (t?.Text && t?.FirstURL) {
          items.push({
            title: String(t.Text).split(' - ')[0].slice(0, 80),
            url: String(t.FirstURL),
            snippet: String(t.Text),
            source: 'DuckDuckGo',
          });
        }
      }
    })(),
  ]);

  res.json({ items: items.slice(0, 12) });
}

// Pure Node.js STORE ZIP archiver (zero external packages, path-traversal confined)
function buildStoreZipBuffer(baseDir: string, rootPrefix: string): Buffer {
  const resolvedBase = path.resolve(baseDir);
  const files: Array<{ relPath: string; data: Buffer; crc: number }> = [];

  const walk = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const ent of entries) {
      if (ent.name.startsWith('.')) continue;
      const full = path.resolve(dir, ent.name);
      if (!full.startsWith(resolvedBase + path.sep)) continue;
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile()) {
        const data = fs.readFileSync(full);
        const rel = `${rootPrefix}/${path.relative(resolvedBase, full).replace(/\\/g, '/')}`;
        files.push({ relPath: rel, data, crc: zlib.crc32(data) >>> 0 });
      }
    }
  };

  walk(resolvedBase);

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBuf = Buffer.from(f.relPath, 'utf8');
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // local file header sig
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(0, 8); // STORE (no compression)
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(f.crc, 14);
    localHeader.writeUInt32LE(f.data.length, 18);
    localHeader.writeUInt32LE(f.data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, f.data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // central dir sig
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(f.crc, 16);
    centralHeader.writeUInt32LE(f.data.length, 20);
    centralHeader.writeUInt32LE(f.data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + f.data.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

export function handleDownloadExtensionZip(_req: Request, res: Response): void {
  const dir = path.resolve(process.cwd(), 'chrome-extension');
  if (!fs.existsSync(dir)) {
    res.status(404).json({ error: 'Extension package not found' });
    return;
  }
  const zipBuf = buildStoreZipBuffer(dir, 'motherland-browser-extension');
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="motherland-browser-extension.zip"');
  res.send(zipBuf);
}

export function handleDownloadAndroidAppZip(_req: Request, res: Response): void {
  const dir = path.resolve(process.cwd(), 'android-app');
  if (!fs.existsSync(dir)) {
    res.status(404).json({ error: 'Android project package not found' });
    return;
  }
  const zipBuf = buildStoreZipBuffer(dir, 'motherland-android-webview');
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="motherland-android-webview.zip"');
  res.send(zipBuf);
}
