// Offline "model" so the whole app can be tried without any API key.
export function mockComplete({ stage, product = {}, calendar = [], posts = [] }) {
  const name = product.name || 'Your product';
  if (stage === 'strategist') {
    return JSON.stringify({
      positioning: `${name}: ${product.description || 'a product people will love'}`,
      audience: product.audience || 'Early adopters',
      pillars: ['Problem & pain', 'Product in action', 'Social proof', 'Behind the scenes'],
      hooks: ['Stop doing this the hard way', 'We built this because…', 'Here is what changed for our users'],
      calendar: (product.platforms || ['linkedin']).flatMap((platform) =>
        Array.from({ length: product.count || 3 }, (_, i) => ({
          day: i * 2 + 1, platform, pillar: ['Problem & pain', 'Product in action', 'Social proof'][i % 3],
          angle: `Angle ${i + 1} for ${platform}`,
        }))),
    });
  }
  if (stage === 'writer') {
    return JSON.stringify({
      posts: calendar.map((c, i) => {
        const body = `[mock] ${c.pillar}: ${name} makes this easier. Post ${i + 1} for ${c.platform}.\n\nTry it today.`;
        return {
          platform: c.platform, day: c.day,
          text: c.platform === 'gmail' ? `Subject: A smarter way with ${name}\n\n${body}` : body,
          hashtags: c.platform === 'gmail' ? [] : ['#marketing', `#${name.replace(/\W/g, '')}`],
          imagePrompt: `Clean product-focused visual for ${name}, ${c.pillar}`,
          cta: 'Try it today',
        };
      }),
    });
  }
  if (stage === 'critic') {
    return JSON.stringify({ reviews: posts.map((_, index) => ({ index, score: 9, issues: [] })) });
  }
  if (stage === 'rewrite') {
    return JSON.stringify({ text: '[mock] Rewritten post.', hashtags: ['#mock'] });
  }
  return 'ok';
}
