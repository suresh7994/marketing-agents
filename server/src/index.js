import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getSettings, saveSettings, maskedSettings, products, posts } from './store.js';
import { PROVIDERS, configuredProviders, isConfigured, complete } from './llm/index.js';
import { runCampaign, newRun, getRun, rewritePost } from './agent/pipeline.js';
import { getPrompts, savePrompts, DEFAULT_PROMPTS, MASTER_PROMPT, PLATFORM_RULES } from './agent/prompts.js';
import { verify, googleAuthUrl, googleAuthCallback, linkedinAuthUrl, linkedinAuthCallback, facebookAuthUrl, facebookAuthCallback } from './social/index.js';
import { publishPost, startScheduler } from './scheduler.js';
import { generateImage, generateVideo, mediaDir } from './media.js';

export const app = express();
app.use(cors({ origin: /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/ }));
app.use(express.json({ limit: '1mb' }));

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(400).json({ error: e.message }));

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// ---- settings & providers
app.get('/api/settings', (_req, res) => res.json(maskedSettings()));
app.put('/api/settings', wrap((req, res) => { saveSettings(req.body || {}); res.json(maskedSettings()); }));
app.get('/api/providers', (_req, res) =>
  res.json(PROVIDERS.map((name) => ({ name, configured: isConfigured(name), model: getSettings().models[name]?.model }))));
app.post('/api/providers/:name/test', wrap(async (req, res) => {
  const out = await complete({ provider: req.params.name, system: 'Reply with one short word.', prompt: 'Say hello.', maxTokens: 20, hint: {} });
  res.json({ ok: true, reply: String(out).slice(0, 80) });
}));
app.post('/api/social/:platform/test', wrap(async (req, res) => res.json({ ok: true, message: await verify(req.params.platform) })));

// ---- oauth sign-in ("Sign in with Google / LinkedIn / Facebook")
const OAUTH = {
  google: { key: 'gmail', authUrl: googleAuthUrl, exchange: googleAuthCallback },
  linkedin: { key: 'linkedin', authUrl: linkedinAuthUrl, exchange: linkedinAuthCallback },
  facebook: { key: 'facebook', creds: ['facebook', 'instagram'], authUrl: facebookAuthUrl, exchange: facebookAuthCallback }, // one Meta app fills both sections
};
const oauthPending = new Map(); // state -> UI origin to return to
const oauthCreds = (o) => {
  const s = getSettings().social;
  return (o.creds || [o.key]).map((k) => s[k]).find((c) => c?.clientId && c?.clientSecret) || s[o.key] || {};
};
app.get('/api/auth/:provider', (req, res) => {
  const o = OAUTH[req.params.provider];
  if (!o) return res.status(404).send('Unknown provider');
  const c = oauthCreds(o);
  if (!c.clientId || !c.clientSecret) return res.status(400).send(`Set a ${req.params.provider} OAuth client ID and secret in Accounts & Models first.`);
  const state = crypto.randomUUID();
  let uiOrigin = `${req.protocol}://${req.get('host')}`; // same-origin in production
  try { uiOrigin = new URL(req.get('referer') || '').origin || uiOrigin; } catch {}
  oauthPending.set(state, uiOrigin);
  while (oauthPending.size > 20) oauthPending.delete(oauthPending.keys().next().value);
  res.redirect(o.authUrl({ clientId: c.clientId, redirectUri: `${req.protocol}://${req.get('host')}/api/auth/${req.params.provider}/callback`, state }));
});
app.get('/api/auth/:provider/callback', wrap(async (req, res) => {
  const o = OAUTH[req.params.provider];
  const uiOrigin = oauthPending.get(req.query.state);
  oauthPending.delete(req.query.state);
  if (!o) return res.status(404).send('Unknown provider');
  if (req.query.error) throw new Error(`${req.params.provider} sign-in failed: ${req.query.error_description || req.query.error}`);
  if (!req.query.code || !uiOrigin) throw new Error('Invalid OAuth callback (state mismatch — try signing in again)');
  const c = oauthCreds(o);
  const tokens = await o.exchange({
    code: req.query.code, clientId: c.clientId, clientSecret: c.clientSecret,
    redirectUri: `${req.protocol}://${req.get('host')}/api/auth/${req.params.provider}/callback`,
  });
  const byPlatform = 'facebook' in tokens ? tokens : { [o.key]: tokens }; // Meta's flow returns {facebook:…, instagram:…}
  for (const fields of Object.values(byPlatform)) {
    for (const f of Object.keys(fields)) if (fields[f] === '') delete fields[f]; // don't blank values the user set manually
  }
  saveSettings({ social: byPlatform });
  res.redirect(`${uiOrigin}?tab=settings&connected=${req.params.provider}`);
}));

// ---- prompts
app.get('/api/prompts', (_req, res) => res.json({ prompts: getPrompts(), defaults: DEFAULT_PROMPTS, master: MASTER_PROMPT, platformRules: PLATFORM_RULES }));
app.put('/api/prompts', wrap((req, res) => res.json({ prompts: savePrompts(req.body || {}) })));

// ---- products
app.get('/api/products', (_req, res) => res.json(products.all()));
app.post('/api/products', wrap((req, res) => {
  const b = req.body || {};
  if (!b.name?.trim() || !b.description?.trim()) throw new Error('Name and description are required');
  res.json(products.add({ name: b.name.trim(), url: b.url || '', description: b.description.trim(), audience: b.audience || '', tone: b.tone || '', goal: b.goal || '', language: b.language || 'English', platforms: b.platforms || ['linkedin'] }));
}));
app.put('/api/products/:id', wrap((req, res) => {
  if (!products.get(req.params.id)) throw new Error('Not found');
  const { id, createdAt, ...patch } = req.body || {};
  res.json(products.update(req.params.id, patch));
}));
app.delete('/api/products/:id', wrap((req, res) => {
  products.remove(req.params.id);
  for (const p of posts.all().filter((x) => x.productId === req.params.id)) posts.remove(p.id);
  res.json({ ok: true });
}));

// ---- agent run (async job, UI polls)
app.post('/api/products/:id/generate', wrap((req, res) => {
  const product = products.get(req.params.id);
  if (!product) throw new Error('Product not found');
  const count = Math.min(Math.max(parseInt(req.body?.count ?? 3, 10) || 3, 1), 10);
  const run = newRun(product.id);
  runCampaign(run, { product, count, platforms: req.body?.platforms });
  res.json({ runId: run.id });
}));
app.get('/api/runs/:id', wrap((req, res) => {
  const run = getRun(req.params.id);
  if (!run) throw new Error('Run not found');
  res.json(run);
}));

// ---- posts
app.get('/api/posts', (req, res) => {
  const all = posts.all().filter((p) => !req.query.productId || p.productId === req.query.productId);
  res.json(all.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)));
});
app.get('/api/posts/:id', wrap((req, res) => {
  const post = posts.get(req.params.id);
  if (!post) throw new Error('Post not found');
  res.json(post);
}));
app.post('/api/posts', wrap((req, res) => {
  const { platform, text, productId, hashtags, imageUrl, cta } = req.body || {};
  if (!['facebook', 'instagram', 'linkedin', 'gmail'].includes(platform)) throw new Error('Pick a platform');
  if (!text?.trim()) throw new Error('Post text is required');
  res.json(posts.add({
    productId: productId || null, platform, text: text.trim(),
    hashtags: (hashtags || []).filter(Boolean), imageUrl: imageUrl || '',
    imagePrompt: '', cta: cta || '', notes: '', status: 'draft', score: null,
    day: null, scheduledAt: null, publishedAt: null, platformPostId: null,
    mediaUrl: null, mediaType: null, mediaError: null, error: null, dryRun: false,
  }));
}));
app.use('/api/media', express.static(mediaDir));

// ---- media generation (async; UI polls the post until mediaUrl/mediaError lands)
app.post('/api/posts/:id/media', wrap(async (req, res) => {
  const post = posts.get(req.params.id);
  if (!post) throw new Error('Post not found');
  const type = req.body?.type === 'video' ? 'video' : 'image';
  posts.update(post.id, { mediaError: null });
  (type === 'video' ? generateVideo : generateImage)(req.body?.prompt || post.imagePrompt || post.text.slice(0, 400))
    .then((mediaUrl) => posts.update(post.id, { mediaUrl, mediaType: type, mediaError: null }))
    .catch((e) => posts.update(post.id, { mediaError: e.message }));
  res.json({ ok: true });
}));
app.patch('/api/posts/:id', wrap((req, res) => {
  const post = posts.get(req.params.id);
  if (!post) throw new Error('Post not found');
  if (post.status === 'published') throw new Error('Published posts cannot be edited');
  const allowed = ['text', 'hashtags', 'imageUrl', 'imagePrompt', 'status', 'scheduledAt'];
  const patch = Object.fromEntries(Object.entries(req.body || {}).filter(([k]) => allowed.includes(k)));
  if (patch.status && !['draft', 'approved', 'scheduled'].includes(patch.status)) throw new Error('Invalid status');
  if (patch.status === 'scheduled' && !(patch.scheduledAt ?? post.scheduledAt)) throw new Error('Pick a date and time to schedule');
  if (patch.status === 'draft' || patch.status === 'approved') patch.scheduledAt = null;
  res.json(posts.update(post.id, { ...patch, error: null }));
}));
app.delete('/api/posts/:id', wrap((req, res) => { posts.remove(req.params.id); res.json({ ok: true }); }));
app.post('/api/posts/:id/publish', wrap(async (req, res) => {
  const post = posts.get(req.params.id);
  if (!post) throw new Error('Post not found');
  if (post.status === 'draft') throw new Error('Approve the post before publishing');
  res.json(await publishPost(post.id));
}));
app.post('/api/posts/:id/regenerate', wrap(async (req, res) => {
  const post = posts.get(req.params.id);
  if (!post) throw new Error('Post not found');
  if (post.status === 'published') throw new Error('Published posts cannot be edited');
  const out = await rewritePost(post, products.get(post.productId), req.body?.instruction || 'Write a stronger version.');
  res.json(posts.update(post.id, { ...out, status: 'draft', scheduledAt: null }));
}));

// ---- production: serve the built UI
const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 4000;
  startScheduler();
  // Bound to localhost: there is no login, so do not expose it to a network without adding auth.
  app.listen(port, process.env.HOST || '127.0.0.1', () => {
    console.log(`Marketing Agent API on http://localhost:${port}  (configured: ${configuredProviders().join(', ')})`);
  });
}
