import { getSettings } from '../store.js';

export const PROVIDERS = ['anthropic', 'openai', 'groq', 'gemini', 'mock'];

async function post(name, url, headers, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) {
    const msg = data?.error?.message || (typeof data?.error === 'string' ? data.error : '') || text.slice(0, 300);
    throw new Error(`${name} ${res.status}: ${msg}`);
  }
  return data;
}

const adapters = {
  async anthropic({ apiKey, model }, { system, prompt, maxTokens }) {
    const d = await post('Anthropic', 'https://api.anthropic.com/v1/messages',
      { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      { model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: prompt }] });
    return (d.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  },

  async openai({ apiKey, model }, { system, prompt, json }) {
    const d = await post('OpenAI', 'https://api.openai.com/v1/chat/completions',
      { authorization: `Bearer ${apiKey}` },
      { model, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
        ...(json ? { response_format: { type: 'json_object' } } : {}) });
    return d.choices?.[0]?.message?.content ?? '';
  },

  // Groq exposes an OpenAI-compatible endpoint
  async groq({ apiKey, model }, { system, prompt, json, maxTokens }) {
    const d = await post('Groq', 'https://api.groq.com/openai/v1/chat/completions',
      { authorization: `Bearer ${apiKey}` },
      { model, max_tokens: maxTokens, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
        ...(json ? { response_format: { type: 'json_object' } } : {}) });
    return d.choices?.[0]?.message?.content ?? '';
  },

  async gemini({ apiKey, model }, { system, prompt, json, maxTokens }) {
    const d = await post('Gemini',
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      { 'x-goog-api-key': apiKey },
      { systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: maxTokens, ...(json ? { responseMimeType: 'application/json' } : {}) } });
    return (d.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  },
};

export function isConfigured(provider) {
  if (provider === 'mock') return true;
  return Boolean(getSettings().models[provider]?.apiKey);
}

export function configuredProviders() {
  return PROVIDERS.filter(isConfigured);
}

/** One raw completion against one provider. */
export async function complete({ provider, system, prompt, json = false, maxTokens = 4096, hint }) {
  if (provider === 'mock') {
    const { mockComplete } = await import('./mock.js');
    return mockComplete(hint || {});
  }
  const cfg = getSettings().models[provider];
  if (!cfg) throw new Error(`Unknown provider "${provider}"`);
  if (!cfg.apiKey) throw new Error(`No API key for ${provider}. Add it in Settings or pick another provider.`);
  return adapters[provider](cfg, { system, prompt, json, maxTokens });
}

export function extractJson(text) {
  const t = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(t); } catch { /* fall through */ }
  const a = t.search(/[\[{]/);
  const b = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
  throw new Error('Model did not return valid JSON');
}

/** JSON completion with one automatic repair retry. */
export async function completeJson(args) {
  const raw = await complete({ ...args, json: true });
  try { return extractJson(raw); } catch {
    const retry = await complete({
      ...args, json: true,
      prompt: `${args.prompt}\n\nYour previous reply was not valid JSON. Reply again with ONLY the JSON object, no prose, no code fences.`,
    });
    return extractJson(retry);
  }
}
