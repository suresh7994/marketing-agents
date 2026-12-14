import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const dir = process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
fs.mkdirSync(dir, { recursive: true });

function file(name) { return path.join(dir, `${name}.json`); }

export function read(name, fallback) {
  try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return fallback; }
}
export function write(name, data) {
  fs.writeFileSync(file(name), JSON.stringify(data, null, 2));
  return data;
}

// Generic collection helper: products, posts
export function collection(name) {
  return {
    all: () => read(name, []),
    get: (id) => read(name, []).find((x) => x.id === id),
    add: (item) => {
      const rec = { id: randomUUID(), createdAt: new Date().toISOString(), ...item };
      write(name, [...read(name, []), rec]);
      return rec;
    },
    update: (id, patch) => {
      let out;
      write(name, read(name, []).map((x) => (x.id === id ? (out = { ...x, ...patch }) : x)));
      return out;
    },
    remove: (id) => write(name, read(name, []).filter((x) => x.id !== id)),
  };
}

const DEFAULT_SETTINGS = {
  models: {
    anthropic: { apiKey: '', model: 'claude-sonnet-4-5' },
    openai: { apiKey: '', model: 'gpt-4o' },
    groq: { apiKey: '', model: 'llama-3.3-70b-versatile' },
    gemini: { apiKey: '', model: 'gemini-2.0-flash' },
  },
  // which provider runs each agent stage (any of: anthropic, openai, groq, gemini, mock)
  pipeline: { strategist: 'anthropic', writer: 'openai', critic: 'groq' },
  // media generation providers ('auto' = first configured key that supports it)
  media: { imageProvider: 'auto', videoProvider: 'auto', imageModel: 'imagen-4.0-generate-001', videoModel: 'veo-3.0-generate-preview' },
  social: {
    dryRun: true, // safe by default: never publishes until you turn this off
    facebook: { pageId: '', accessToken: '', clientId: '', clientSecret: '', userToken: '', expiresAt: 0, name: '' },
    instagram: { igUserId: '', accessToken: '', clientId: '', clientSecret: '', userToken: '', expiresAt: 0, name: '' },
    linkedin: { authorUrn: '', accessToken: '', clientId: '', clientSecret: '', refreshToken: '', expiresAt: 0, name: '', email: '' },
    gmail: { to: '', accessToken: '', clientId: '', clientSecret: '', refreshToken: '', expiresAt: 0, email: '' },
  },
};

const SOCIAL_KEYS = ['facebook', 'instagram', 'linkedin', 'gmail'];
const SECRET_FIELDS = ['accessToken', 'clientSecret', 'refreshToken', 'userToken'];

const ENV_KEYS = { anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY', groq: 'GROQ_API_KEY', gemini: 'GEMINI_API_KEY' };
const SOCIAL_ENV = {
  gmail: { clientId: 'GOOGLE_CLIENT_ID', clientSecret: 'GOOGLE_CLIENT_SECRET' },
  linkedin: { clientId: 'LINKEDIN_CLIENT_ID', clientSecret: 'LINKEDIN_CLIENT_SECRET' },
  facebook: { clientId: 'META_CLIENT_ID', clientSecret: 'META_CLIENT_SECRET' }, // one Meta app covers both
  instagram: { clientId: 'META_CLIENT_ID', clientSecret: 'META_CLIENT_SECRET' },
};

export function getSettings() {
  const saved = read('settings', {});
  const s = {
    models: { ...DEFAULT_SETTINGS.models },
    pipeline: { ...DEFAULT_SETTINGS.pipeline, ...(saved.pipeline || {}) },
    media: { ...DEFAULT_SETTINGS.media, ...(saved.media || {}) },
    social: { ...DEFAULT_SETTINGS.social, ...(saved.social || {}) },
  };
  for (const k of Object.keys(DEFAULT_SETTINGS.models)) {
    s.models[k] = { ...DEFAULT_SETTINGS.models[k], ...(saved.models?.[k] || {}) };
    if (!s.models[k].apiKey && process.env[ENV_KEYS[k]]) s.models[k].apiKey = process.env[ENV_KEYS[k]];
  }
  for (const k of SOCIAL_KEYS) {
    s.social[k] = { ...DEFAULT_SETTINGS.social[k], ...(saved.social?.[k] || {}) };
  }
  for (const [k, fields] of Object.entries(SOCIAL_ENV)) {
    for (const [f, env] of Object.entries(fields)) {
      if (!s.social[k][f] && process.env[env]) s.social[k][f] = process.env[env];
    }
  }
  return s;
}

export function saveSettings(next) {
  const cur = getSettings();
  const merged = {
    models: { ...cur.models }, pipeline: { ...cur.pipeline, ...(next.pipeline || {}) }, media: { ...cur.media, ...(next.media || {}) },
    social: { ...cur.social, ...(next.social || {}) },
  };
  for (const k of Object.keys(cur.models)) {
    merged.models[k] = { ...cur.models[k], ...(next.models?.[k] || {}) };
    // masked values coming back from the UI must not overwrite real keys
    if (String(merged.models[k].apiKey).startsWith('••')) merged.models[k].apiKey = cur.models[k].apiKey;
  }
  for (const k of SOCIAL_KEYS) {
    merged.social[k] = { ...cur.social[k], ...(next.social?.[k] || {}) };
    for (const f of SECRET_FIELDS) {
      if (String(merged.social[k][f]).startsWith('••')) merged.social[k][f] = cur.social[k][f];
    }
  }
  write('settings', merged);
  return merged;
}

const mask = (v) => (v ? '••••' + String(v).slice(-4) : '');
export function maskedSettings() {
  const s = structuredClone(getSettings());
  for (const k of Object.keys(s.models)) s.models[k].apiKey = mask(s.models[k].apiKey);
  for (const k of SOCIAL_KEYS) for (const f of SECRET_FIELDS) s.social[k][f] = mask(s.social[k][f]);
  return s;
}

export const products = collection('products');
export const posts = collection('posts');
