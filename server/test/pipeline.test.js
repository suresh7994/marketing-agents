import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ma-'));

const { extractJson } = await import('../src/llm/index.js');
const { saveSettings, products, posts } = await import('../src/store.js');
const { runCampaign, newRun } = await import('../src/agent/pipeline.js');
const { publishPost } = await import('../src/scheduler.js');

test('extractJson handles fences and prose', () => {
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('Sure! {"a":[1,2]} done'), { a: [1, 2] });
  assert.throws(() => extractJson('nope'));
});

test('mock pipeline creates drafts for every platform', async () => {
  saveSettings({ pipeline: { strategist: 'mock', writer: 'mock', critic: 'mock' } });
  const product = products.add({ name: 'Acme', description: 'Does things', platforms: ['facebook', 'instagram', 'linkedin', 'gmail'] });
  const run = newRun(product.id);
  await runCampaign(run, { product, count: 2 });
  assert.equal(run.status, 'done', run.error);
  assert.equal(run.postIds.length, 8);
  const mail = posts.all().find((p) => p.platform === 'gmail');
  assert.match(mail.text, /^Subject: /);
  assert.ok(run.steps.some((s) => s.name === 'critic' && s.status === 'done'));
  assert.ok(posts.all().every((p) => p.status === 'draft'));
});

test('dry run publish never calls a network', async () => {
  const [p] = posts.all();
  const out = await publishPost(p.id);
  assert.equal(out.status, 'published');
  assert.equal(out.dryRun, true);
});
