import fs from 'node:fs';
import path from 'node:path';
import { getSettings, saveSettings } from '../store.js';
import { mediaDir } from '../media.js';

const GRAPH = 'https://graph.facebook.com/v21.0';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/userinfo.email';

async function call(name, url, init) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) throw new Error(`${name} ${res.status}: ${data?.error?.message || data?.message || text.slice(0, 300)}`);
  return data;
}

const form = (obj) => new URLSearchParams(obj);

export const composeText = (post) =>
  [post.text, (post.hashtags || []).join(' ')].filter(Boolean).join('\n\n');

// post.mediaUrl points at a generated file in data/media — load it for upload/attachment
function localMedia(post) {
  if (!post.mediaUrl?.startsWith('/api/media/')) return null;
  const file = path.join(mediaDir, path.basename(post.mediaUrl));
  if (!fs.existsSync(file)) return null;
  const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', mp4: 'video/mp4', webm: 'video/webm' }[post.mediaUrl.split('.').pop()] || 'application/octet-stream';
  return { buf: fs.readFileSync(file), mime, name: path.basename(post.mediaUrl), kind: mime.startsWith('video') ? 'video' : 'image' };
}

export function googleAuthUrl({ clientId, redirectUri, state }) {
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + form({
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code',
    scope: GOOGLE_SCOPE, access_type: 'offline', prompt: 'consent', state,
  });
}

/** Exchange an OAuth code for tokens; returns the gmail settings fields to save. */
export async function googleAuthCallback({ code, clientId, clientSecret, redirectUri }) {
  const t = await call('Google', GOOGLE_TOKEN, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: form({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
  });
  const u = await call('Google', 'https://www.googleapis.com/oauth2/v2/userinfo', { headers: { authorization: `Bearer ${t.access_token}` } }).catch(() => ({}));
  return { accessToken: t.access_token, refreshToken: t.refresh_token || '', expiresAt: Date.now() + (t.expires_in || 3600) * 1000, email: u.email || '' };
}

/** A usable Gmail access token: the stored one, renewed via the saved refresh token when expired. */
export async function gmailAccessToken() {
  const g = getSettings().social.gmail;
  if (g.refreshToken && g.clientId && g.clientSecret && Number(g.expiresAt || 0) < Date.now() + 60_000) {
    const d = await call('Google', GOOGLE_TOKEN, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form({ client_id: g.clientId, client_secret: g.clientSecret, refresh_token: g.refreshToken, grant_type: 'refresh_token' }),
    });
    saveSettings({ social: { gmail: { accessToken: d.access_token, expiresAt: Date.now() + (d.expires_in || 3600) * 1000, ...(d.refresh_token ? { refreshToken: d.refresh_token } : {}) } } });
    return d.access_token;
  }
  return g.accessToken;
}

export function linkedinAuthUrl({ clientId, redirectUri, state }) {
  return 'https://www.linkedin.com/oauth/v2/authorization?' + form({
    response_type: 'code', client_id: clientId, redirect_uri: redirectUri,
    scope: 'openid profile email w_member_social', state,
  });
}

/** Exchange a LinkedIn OAuth code; returns the linkedin settings fields to save (incl. auto-filled authorUrn). */
export async function linkedinAuthCallback({ code, clientId, clientSecret, redirectUri }) {
  const t = await call('LinkedIn', 'https://www.linkedin.com/oauth/v2/accessToken', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: form({ grant_type: 'authorization_code', code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri }),
  });
  const u = await call('LinkedIn', 'https://api.linkedin.com/v2/userinfo', { headers: { authorization: `Bearer ${t.access_token}` } }).catch(() => ({}));
  return {
    accessToken: t.access_token, refreshToken: t.refresh_token || '',
    expiresAt: Date.now() + (t.expires_in || 5184000) * 1000, // LinkedIn tokens live ~60 days
    authorUrn: u.sub ? `urn:li:person:${u.sub}` : '', name: u.name || '', email: u.email || '',
  };
}

/** A usable LinkedIn access token: the stored one, renewed via the saved refresh token when expired. */
export async function linkedinAccessToken() {
  const l = getSettings().social.linkedin;
  if (l.refreshToken && l.clientId && l.clientSecret && Number(l.expiresAt || 0) < Date.now() + 60_000) {
    const d = await call('LinkedIn', 'https://www.linkedin.com/oauth/v2/accessToken', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form({ grant_type: 'refresh_token', refresh_token: l.refreshToken, client_id: l.clientId, client_secret: l.clientSecret }),
    });
    saveSettings({ social: { linkedin: { accessToken: d.access_token, expiresAt: Date.now() + (d.expires_in || 5184000) * 1000, ...(d.refresh_token ? { refreshToken: d.refresh_token } : {}) } } });
    return d.access_token;
  }
  return l.accessToken;
}

export function facebookAuthUrl({ clientId, redirectUri, state }) {
  return 'https://www.facebook.com/v21.0/dialog/oauth?' + form({
    client_id: clientId, redirect_uri: redirectUri, state,
    scope: 'pages_manage_posts,pages_show_list,pages_read_engagement,instagram_basic,instagram_content_publish',
  });
}

/** Exchange a Meta OAuth code; returns { facebook: fields, instagram: fields } to save (ig only if the Page has a linked Business account). */
export async function facebookAuthCallback({ code, clientId, clientSecret, redirectUri }) {
  const t = await call('Meta', `${GRAPH}/oauth/access_token?` + form({ client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, code }), {});
  const lt = await call('Meta', `${GRAPH}/oauth/access_token?` + form({ grant_type: 'fb_exchange_token', client_id: clientId, client_secret: clientSecret, fb_exchange_token: t.access_token }), {}).catch(() => t);
  const userToken = lt.access_token;
  const pages = await call('Meta', `${GRAPH}/me/accounts?` + form({ fields: 'id,name,access_token,instagram_business_account', access_token: userToken }), {});
  const page = pages.data?.[0];
  if (!page) throw new Error('No Facebook Page found on this account — create or link a Page first');
  const base = { userToken, expiresAt: Date.now() + (lt.expires_in || 5184000) * 1000 }; // long-lived ~60 days
  return {
    facebook: { accessToken: page.access_token, pageId: page.id, name: page.name, ...base },
    instagram: page.instagram_business_account
      ? { accessToken: page.access_token, igUserId: page.instagram_business_account.id, name: page.name, ...base }
      : {},
  };
}

const connectors = {
  async facebook(post, { pageId, accessToken }) {
    if (!pageId || !accessToken) throw new Error('Facebook Page ID and token are not set');
    const message = composeText(post);
    const m = localMedia(post);
    if (m) { // generated media uploads as multipart source (no public URL needed)
      const fd = new FormData();
      fd.append('access_token', accessToken);
      fd.append(m.kind === 'video' ? 'description' : 'caption', message);
      fd.append('source', new Blob([m.buf], { type: m.mime }), m.name);
      const d = await call('Facebook', `${GRAPH}/${pageId}/${m.kind === 'video' ? 'videos' : 'photos'}`, { method: 'POST', body: fd });
      return { id: d.post_id || d.id };
    }
    const d = post.imageUrl
      ? await call('Facebook', `${GRAPH}/${pageId}/photos`, { method: 'POST', body: form({ url: post.imageUrl, caption: message, access_token: accessToken }) })
      : await call('Facebook', `${GRAPH}/${pageId}/feed`, { method: 'POST', body: form({ message, access_token: accessToken }) });
    return { id: d.post_id || d.id };
  },

  async instagram(post, { igUserId, accessToken }) {
    if (!igUserId || !accessToken) throw new Error('Instagram user ID and token are not set');
    if (!post.imageUrl) throw new Error('Instagram needs a public image URL on the post');
    const c = await call('Instagram', `${GRAPH}/${igUserId}/media`, {
      method: 'POST', body: form({ image_url: post.imageUrl, caption: composeText(post), access_token: accessToken }),
    });
    for (let i = 0; i < 6; i++) { // wait until the container is ready
      const s = await call('Instagram', `${GRAPH}/${c.id}?fields=status_code&access_token=${accessToken}`, {});
      if (s.status_code === 'FINISHED') break;
      if (s.status_code === 'ERROR') throw new Error('Instagram could not process the image');
      await new Promise((r) => setTimeout(r, 2000));
    }
    const d = await call('Instagram', `${GRAPH}/${igUserId}/media_publish`, {
      method: 'POST', body: form({ creation_id: c.id, access_token: accessToken }),
    });
    return { id: d.id };
  },

  async linkedin(post, { authorUrn }) {
    if (!authorUrn) throw new Error('LinkedIn author URN is not set (sign in with LinkedIn to fill it automatically)');
    const accessToken = await linkedinAccessToken();
    if (!accessToken) throw new Error('LinkedIn is not connected: sign in or paste an access token');
    // LinkedIn "little text" format reserves these characters (# is kept so hashtags work)
    const commentary = composeText(post).replace(/([\\|{}@\[\]()<>*_~])/g, '\\$1');
    const res = await fetch('https://api.linkedin.com/rest/posts', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`, 'content-type': 'application/json',
        'linkedin-version': '202411', 'x-restli-protocol-version': '2.0.0',
      },
      body: JSON.stringify({
        author: authorUrn, commentary, visibility: 'PUBLIC',
        distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
        lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`LinkedIn ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return { id: res.headers.get('x-restli-id') || 'created' };
  },

  async gmail(post, { to }) {
    if (!to) throw new Error('Gmail recipient is not set');
    const accessToken = await gmailAccessToken();
    if (!accessToken) throw new Error('Gmail is not connected: sign in with Google or paste an access token');
    // the writer puts "Subject: ..." on the first line (see PLATFORM_RULES)
    const m = post.text.match(/^\s*Subject:\s*(.+?)(?:\r?\n|$)/i);
    const subject = m ? m[1].trim() : 'A quick update';
    let body = (m ? post.text.slice(m[0].length) : post.text).trim();
    if (post.imageUrl) body += `\n\n${post.imageUrl}`;
    const enc = (s) => (/[^\x20-\x7E]/.test(s) ? `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=` : s);
    const headers = `To: ${to.replace(/[\r\n]+/g, '')}\r\nSubject: ${enc(subject.replace(/[\r\n]+/g, ' '))}\r\nMIME-Version: 1.0\r\n`;
    const media = localMedia(post);
    const raw = Buffer.from(media
      ? `${headers}Content-Type: multipart/mixed; boundary="mab"\r\n\r\n--mab\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${body}\r\n` +
        `--mab\r\nContent-Type: ${media.mime}\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="${media.name}"\r\n\r\n${media.buf.toString('base64')}\r\n--mab--`
      : `${headers}Content-Type: text/plain; charset=UTF-8\r\n\r\n${body}`, 'utf8').toString('base64url');
    const d = await call('Gmail', 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ raw }),
    });
    return { id: d.id };
  },
};

export async function publish(post) {
  const social = getSettings().social;
  if (social.dryRun) return { id: `dry-run-${Date.now()}`, dryRun: true };
  const fn = connectors[post.platform];
  if (!fn) throw new Error(`Unsupported platform ${post.platform}`);
  return fn(post, social[post.platform]);
}

export async function verify(platform) {
  const s = getSettings().social[platform];
  if (platform === 'facebook') {
    if (!s.pageId || !s.accessToken) throw new Error('Page ID and token are required');
    const d = await call('Facebook', `${GRAPH}/${s.pageId}?fields=name&access_token=${s.accessToken}`, {});
    return `Connected to Page "${d.name}"`;
  }
  if (platform === 'instagram') {
    if (!s.igUserId || !s.accessToken) throw new Error('Instagram user ID and token are required');
    const d = await call('Instagram', `${GRAPH}/${s.igUserId}?fields=username&access_token=${s.accessToken}`, {});
    return `Connected to @${d.username}`;
  }
  if (platform === 'linkedin') {
    if (!s.authorUrn) throw new Error('Author URN is required (sign in with LinkedIn to fill it automatically)');
    const token = await linkedinAccessToken();
    if (!token) throw new Error('LinkedIn is not connected: sign in or paste an access token');
    const d = await call('LinkedIn', 'https://api.linkedin.com/v2/userinfo', { headers: { authorization: `Bearer ${token}` } });
    return `Token valid for ${d.name || 'LinkedIn member'}`;
  }
  if (platform === 'gmail') {
    if (!s.to) throw new Error('Recipient email is required');
    const token = await gmailAccessToken();
    if (!token) throw new Error('Gmail is not connected: sign in with Google or paste an access token');
    const u = await call('Google', 'https://www.googleapis.com/oauth2/v2/userinfo', { headers: { authorization: `Bearer ${token}` } }).catch(() => null);
    if (u?.email) return `Connected as ${u.email}, sends to ${s.to}`;
    const d = await call('Gmail', `https://www.googleapis.com/oauth2/v1/tokeninfo?access_token=${encodeURIComponent(token)}`, {});
    if (!/gmail\.send|mail\.google\.com/.test(d.scope || '')) throw new Error('Token is missing the gmail.send scope');
    return `Token valid (expires in ${d.expires_in}s), sends to ${s.to}`;
  }
  throw new Error('Unknown platform');
}
