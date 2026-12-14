import { completeJson, configuredProviders, isConfigured } from '../llm/index.js';
import { getSettings, posts as postsDb, products as productsDb } from '../store.js';
import { getPrompts, PLATFORM_RULES } from './prompts.js';
import { readSite } from './tools.js';

const runs = new Map();
export const getRun = (id) => runs.get(id);

export function newRun(productId) {
  const run = { id: crypto.randomUUID(), productId, status: 'running', steps: [], postIds: [], error: null };
  runs.set(run.id, run);
  if (runs.size > 50) runs.delete(runs.keys().next().value);
  return run;
}

/** Run one agent stage on its configured provider; fall back to other configured providers on failure. */
async function stage(run, name, { system, prompt, hint }) {
  const primary = getSettings().pipeline[name === 'rewrite' ? 'writer' : name] || 'mock';
  // primary first, then any other configured model; with no keys at all, use the offline mock
  const chain = [primary, ...configuredProviders().filter((p) => p !== primary && p !== 'mock')].filter(isConfigured);
  if (!chain.length) chain.push('mock');
  const step = { name, provider: primary, status: 'running', ms: 0, detail: '' };
  run.steps.push(step);
  const t0 = Date.now();
  let lastErr;
  for (const provider of chain) {
    try {
      step.provider = provider;
      const out = await completeJson({ provider, system, prompt, hint: { stage: name, ...hint } });
      step.status = 'done';
      step.ms = Date.now() - t0;
      if (provider !== primary) step.detail = `${primary} ${isConfigured(primary) ? 'failed' : 'has no key'}; used ${provider}${lastErr ? `: ${lastErr.message}` : ''}`.slice(0, 200);
      return out;
    } catch (e) { lastErr = e; }
  }
  step.status = 'failed';
  step.ms = Date.now() - t0;
  step.detail = lastErr?.message || 'failed';
  throw lastErr;
}

function briefText(p) {
  return [
    `Name: ${p.name}`, `Website: ${p.url || '-'}`, `Description: ${p.description}`,
    `Audience: ${p.audience || 'general'}`, `Brand voice: ${p.tone || 'friendly and clear'}`,
    `Goal: ${p.goal || 'awareness and sign-ups'}`, `Language: ${p.language || 'English'}`,
  ].join('\n');
}

// models sometimes return {"score": {"hook": 8, "clarity": 9, ...}} instead of a number
function numScore(v) {
  const vals = v && typeof v === 'object' ? Object.values(v) : [v];
  const nums = vals.map(Number).filter(Number.isFinite);
  return nums.length ? Math.round(nums.reduce((a, b) => a + b) / nums.length) : null;
}

function cap(platform, text) {
  const limits = { facebook: 63000, instagram: 2200, linkedin: 3000, gmail: 5000 };
  return String(text).slice(0, limits[platform] || 3000);
}

export async function runCampaign(run, { product, count = 3, platforms }) {
  try {
    const plats = (platforms?.length ? platforms : product.platforms?.length ? product.platforms : ['linkedin'])
      .filter((p) => PLATFORM_RULES[p]);
    const prompts = getPrompts();

    // 1. tool: read the website
    let siteText = '';
    if (product.url) {
      const s = { name: 'read_site', provider: 'tool', status: 'running', ms: 0, detail: product.url };
      run.steps.push(s);
      const t0 = Date.now();
      try { siteText = await readSite(product.url); s.status = 'done'; }
      catch (e) { s.status = 'skipped'; s.detail = `${product.url} - ${e.message}`; }
      s.ms = Date.now() - t0;
    }

    // 2. strategist
    const plan = await stage(run, 'strategist', {
      system: prompts.strategist,
      hint: { product: { ...product, platforms: plats, count } },
      prompt: `PRODUCT BRIEF\n${briefText(product)}\n\n${siteText ? `WEBSITE TEXT\n${siteText}\n\n` : ''}` +
        `Create a strategy and a calendar with exactly ${count} posts for each of these platforms: ${plats.join(', ')}.\n` +
        `Return JSON: {"positioning": string, "audience": string, "pillars": string[], "hooks": string[], ` +
        `"calendar": [{"day": number, "platform": "${plats.join('|')}", "pillar": string, "angle": string}]}`,
    });
    const calendar = (plan.calendar || []).filter((c) => plats.includes(c.platform));
    if (!calendar.length) throw new Error('Strategist returned an empty calendar');

    // 3. writer
    const written = await stage(run, 'writer', {
      system: prompts.writer,
      hint: { product, calendar },
      prompt: `PRODUCT BRIEF\n${briefText(product)}\n\nSTRATEGY\n${JSON.stringify({ positioning: plan.positioning, pillars: plan.pillars, hooks: plan.hooks })}\n\n` +
        `PLATFORM RULES\n${plats.map((p) => `- ${p}: ${PLATFORM_RULES[p]}`).join('\n')}\n\n` +
        `CALENDAR\n${JSON.stringify(calendar)}\n\n` +
        `Write one post per calendar entry, in the same order.\n` +
        `Return JSON: {"posts": [{"platform": string, "day": number, "text": string, "hashtags": string[], "imagePrompt": string, "cta": string}]}`,
    });
    let drafts = (written.posts || []).filter((p) => p.text && plats.includes(p.platform));
    if (!drafts.length) throw new Error('Writer returned no posts');

    // 4. critic
    const review = await stage(run, 'critic', {
      system: prompts.critic,
      hint: { posts: drafts },
      prompt: `BRAND VOICE: ${product.tone || 'friendly and clear'}\nPRODUCT: ${product.description}\n\n` +
        `PLATFORM RULES\n${plats.map((p) => `- ${p}: ${PLATFORM_RULES[p]}`).join('\n')}\n\n` +
        `POSTS\n${JSON.stringify(drafts.map((p, index) => ({ index, platform: p.platform, text: p.text, hashtags: p.hashtags })))}\n\n` +
        `Return JSON: {"reviews": [{"index": number, "score": number, "issues": string[], "revised": {"text": string, "hashtags": string[]} | null}]}`,
    }).catch(() => ({ reviews: [] })); // a failed review must not lose the drafts

    const byIndex = new Map((review.reviews || []).map((r) => [r.index, r]));
    const settings = getSettings();
    for (const [i, d] of drafts.entries()) {
      const r = byIndex.get(i) || {};
      const sc = numScore(r.score);
      const final = r.revised?.text && sc != null && sc < 8 ? { ...d, ...r.revised } : d;
      const rec = postsDb.add({
        productId: product.id, platform: d.platform, day: d.day,
        text: cap(d.platform, final.text), hashtags: final.hashtags || [],
        imagePrompt: d.imagePrompt || '', imageUrl: '', cta: d.cta || '',
        score: sc, notes: (r.issues || []).join('; '),
        status: 'draft', scheduledAt: null, dryRun: settings.social.dryRun,
      });
      run.postIds.push(rec.id);
    }
    productsDb.update(product.id, { lastRunAt: new Date().toISOString() });
    run.status = 'done';
  } catch (e) {
    run.status = 'failed';
    run.error = e.message;
  }
}

export async function rewritePost(post, product, instruction) {
  const run = { steps: [] };
  const out = await stage(run, 'rewrite', {
    system: getPrompts().rewrite,
    hint: {},
    prompt: `PLATFORM RULES: ${PLATFORM_RULES[post.platform]}\nBRAND VOICE: ${product?.tone || 'friendly and clear'}\n\n` +
      `CURRENT POST\n${post.text}\nHashtags: ${(post.hashtags || []).join(' ')}\n\nINSTRUCTION: ${instruction}\n\n` +
      `Return JSON: {"text": string, "hashtags": string[]}`,
  });
  return { text: cap(post.platform, out.text), hashtags: out.hashtags || post.hashtags || [] };
}
