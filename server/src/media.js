import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSettings } from './store.js';

export const mediaDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'media');
fs.mkdirSync(mediaDir, { recursive: true });

const GAPI = 'https://generativelanguage.googleapis.com/v1beta';

async function call(name, url, init, timeoutMs = 30_000) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) throw new Error(`${name} ${res.status}: ${String(data?.error?.message || data?.message || text).slice(0, 300)}`);
  return data;
}

const models = () => getSettings().models;
const media = () => getSettings().media || {};

function pick(kind) {
  const want = media()[kind === 'image' ? 'imageProvider' : 'videoProvider'] || 'auto';
  const usable = (p) => models()[p]?.apiKey && (kind === 'image' ? ['openai', 'gemini'] : ['gemini']).includes(p);
  if (want !== 'auto' && usable(want)) return want;
  for (const p of ['gemini', 'openai']) if (usable(p)) return p;
  return null;
}

function save(buf, ext) {
  const name = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  fs.writeFileSync(path.join(mediaDir, name), buf);
  return `/api/media/${name}`;
}

export async function generateImage(prompt) {
  const p = pick('image');
  if (p === 'gemini') {
    const d = await call('Imagen', `${GAPI}/models/${media().imageModel || 'imagen-4.0-generate-001'}:predict`, {
      method: 'POST',
      headers: { 'x-goog-api-key': models().gemini.apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({ instances: [{ prompt }], parameters: { sampleCount: 1, aspectRatio: '4:5' } }),
    }, 120_000);
    const b = d.predictions?.[0]?.bytesBase64Encoded;
    if (!b) throw new Error('Imagen returned no image');
    return save(Buffer.from(b, 'base64'), 'png');
  }
  if (p === 'openai') {
    const d = await call('OpenAI image', 'https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { authorization: `Bearer ${models().openai.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-image-1', prompt, size: '1024x1024' }),
    }, 120_000);
    const b = d.data?.[0]?.b64_json;
    if (!b) throw new Error('OpenAI returned no image');
    return save(Buffer.from(b, 'base64'), 'png');
  }
  throw new Error('No image provider configured — set an OpenAI or Gemini API key');
}

export async function generateVideo(prompt) {
  if (pick('video') !== 'gemini') throw new Error('Video needs a Gemini API key (Veo, paid tier) — set one in Accounts & Models');
  const apiKey = models().gemini.apiKey;
  const op = await call('Veo', `${GAPI}/models/${media().videoModel || 'veo-3.0-generate-preview'}:predictLongRunning`, {
    method: 'POST',
    headers: { 'x-goog-api-key': apiKey, 'content-type': 'application/json' },
    body: JSON.stringify({ instances: [{ prompt }], parameters: { aspectRatio: '16:9', sampleCount: 1 } }),
  }, 60_000);
  const deadline = Date.now() + 6 * 60_000;
  let status = op;
  while (!status.done) {
    if (status.error) throw new Error(`Veo: ${status.error.message}`);
    if (Date.now() > deadline) throw new Error('Veo timed out');
    await new Promise((r) => setTimeout(r, 5000));
    status = await call('Veo', `${GAPI}/${op.name}`, { headers: { 'x-goog-api-key': apiKey } }, 60_000);
  }
  const uri = status.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri;
  if (!uri) throw new Error('Veo returned no video');
  const res = await fetch(uri, { headers: { 'x-goog-api-key': apiKey }, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`Veo download ${res.status}`);
  return save(Buffer.from(await res.arrayBuffer()), 'mp4');
}
