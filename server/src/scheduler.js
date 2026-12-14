import { posts } from './store.js';
import { publish } from './social/index.js';

const inFlight = new Set();

export async function publishPost(id) {
  const post = posts.get(id);
  if (!post) throw new Error('Post not found');
  if (inFlight.has(id)) throw new Error('Post is already being published');
  if (post.status === 'published') throw new Error('Post is already published');
  inFlight.add(id);
  try {
    const result = await publish(post);
    return posts.update(id, {
      status: 'published', publishedAt: new Date().toISOString(),
      platformPostId: result.id, dryRun: Boolean(result.dryRun), error: null,
    });
  } catch (e) {
    return posts.update(id, { status: 'failed', error: e.message });
  } finally {
    inFlight.delete(id);
  }
}

export function startScheduler(intervalMs = 30_000) {
  const tick = async () => {
    const now = Date.now();
    for (const p of posts.all()) {
      if (p.status === 'scheduled' && p.scheduledAt && Date.parse(p.scheduledAt) <= now) {
        await publishPost(p.id).catch(() => {});
      }
    }
  };
  const t = setInterval(tick, intervalMs);
  t.unref();
  return tick;
}
