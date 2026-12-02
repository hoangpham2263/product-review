// Muse Router client (image + video + chat), shared by Product Review and Social Autopilot: keep this file byte-identical in both repos.
// Config: MUSE_ROUTER_BASE / MUSE_ROUTER_KEY (env) or a gitignored JSON file { "base", "key" } (path given by the caller).
// The key is NEVER logged or returned in errors. Output images are small (about 498 px wide, aspect ratio set by `size`): callers decide if that is enough.
import fs from 'node:fs';
import path from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function museConfig(secretsFile = '') {
  let base = process.env.MUSE_ROUTER_BASE || '', key = process.env.MUSE_ROUTER_KEY || '';
  if ((!base || !key) && secretsFile) {
    try { const j = JSON.parse(fs.readFileSync(secretsFile, 'utf8')); base = base || j.base || ''; key = key || j.key || ''; } catch { /* not configured */ }
  }
  base = String(base).replace(/\/+$/, '');
  return { base, key, ok: !!(base && key), host: base ? new URL(base).host : '' };
}

// Result URLs say localhost:8792: point them at the real server host.
export const fixUrl = (url, cfg) => { try { const u = new URL(url); const b = new URL(cfg.base); u.protocol = b.protocol; u.host = b.host; return u.href; } catch { return url; } };

async function call(cfg, method, route, body, { timeoutMs = 240000, retries = 2 } = {}) {
  if (!cfg.ok) throw Object.assign(new Error('Muse Router is not configured (base URL and key).'), { code: 'not_configured' });
  let last;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(cfg.base + route, { method, headers: { Authorization: 'Bearer ' + cfg.key, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal });
      const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
      if (res.ok) return json ?? {};
      const msg = json?.error?.message || ('HTTP ' + res.status);
      if (res.status === 429 || res.status >= 500) {
        const wait = Math.min(60000, (Number(res.headers.get('retry-after')) || 0) * 1000 || 5000 * (attempt + 1));
        last = Object.assign(new Error(msg), { status: res.status, code: res.status === 429 ? 'quota_exceeded' : 'server_error' });
        if (attempt < retries) { await sleep(wait); continue; }
      } else last = Object.assign(new Error(msg), { status: res.status, code: json?.error?.code || 'request_failed' });
      throw last;
    } catch (e) {
      if (e.name === 'AbortError') last = Object.assign(new Error('Muse Router timed out.'), { code: 'timeout' }); else last = e;
      if (e.status && e.status < 500 && e.status !== 429) throw last;
      if (attempt >= retries) throw last;
      await sleep(3000 * (attempt + 1));
    } finally { clearTimeout(timer); }
  }
  throw last;
}

// Images. size is only an ASPECT RATIO ("1024x1792" = 9:16). reference: array of data URLs or public URLs (field `image`).
export async function museImage(cfg, { prompt, n = 1, size = '1024x1024', reference = [], timeoutMs } = {}) {
  const body = { model: 'muse-image', prompt, n, size };
  if (reference.length) body.image = reference.length === 1 ? reference[0] : reference;
  const r = await call(cfg, 'POST', '/images/generations', body, { timeoutMs });
  return (r.data || []).map((d) => ({ url: d.url ? fixUrl(d.url, cfg) : '', b64: d.b64_json || '', revised_prompt: d.revised_prompt || '' })).filter((d) => d.url || d.b64);
}

export async function museDownload(cfg, url, outFile) {
  const res = await fetch(fixUrl(url, cfg), { headers: { Authorization: 'Bearer ' + cfg.key } });
  if (!res.ok) throw Object.assign(new Error('Download failed: HTTP ' + res.status), { status: res.status, code: 'download_failed' });
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, buf);
  return { file: outFile, bytes: buf.length, type: res.headers.get('content-type') || '' };
}

// Video: a background task. Returns the task id; poll with museTask until status is "succeeded" or an error.
export async function museVideoStart(cfg, { prompt, aspect = '9:16', seconds = 10, reference = [] } = {}) {
  const body = { model: 'muse-video', prompt, aspect_ratio: aspect, seconds };
  if (reference.length) body.image = reference[0];
  const r = await call(cfg, 'POST', '/tasks', body, { timeoutMs: 60000 });
  return r.id;
}
export async function museTask(cfg, id) {
  const r = await call(cfg, 'GET', '/tasks/' + encodeURIComponent(id), null, { timeoutMs: 30000, retries: 1 });
  return { id: r.id, status: r.status, error: r.error || null, media: (r.result?.media || []).map((m) => ({ kind: m.kind, url: fixUrl(m.url, cfg) })), text: r.result?.text || '' };
}
export async function museVideo(cfg, opts, { pollMs = 15000, maxMs = 600000 } = {}) {
  const id = await museVideoStart(cfg, opts), t0 = Date.now();
  for (;;) {
    await sleep(pollMs);
    const t = await museTask(cfg, id);
    if (t.status === 'succeeded') return t;
    if (t.status === 'failed' || t.status === 'canceled' || t.error) throw Object.assign(new Error(typeof t.error === 'string' ? t.error : (t.error?.message || 'Muse video failed')), { code: 'generation_failed', task: id });
    if (Date.now() - t0 > maxMs) throw Object.assign(new Error('Muse video timed out.'), { code: 'timeout', task: id });
  }
}

export const museChat = async (cfg, messages) => (await call(cfg, 'POST', '/chat/completions', { model: 'muse-chat', messages })).choices?.[0]?.message?.content || '';
