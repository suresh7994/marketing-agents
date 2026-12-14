import React, { useState } from 'react';
import { api } from '../api.js';

const MODELS = [['anthropic', 'Claude (Anthropic)'], ['openai', 'ChatGPT (OpenAI)'], ['groq', 'Groq'], ['gemini', 'Gemini (Google)']];
const STAGES = [['strategist', 'Strategist (plans)'], ['writer', 'Writer (drafts)'], ['critic', 'Critic (reviews)']];
const SOCIAL = [
  ['facebook', 'Facebook Page', [['pageId', 'Page ID (auto-filled on sign-in)'], ['clientId', 'Meta app ID'], ['clientSecret', 'Meta app secret'], ['accessToken', 'Page access token (manual fallback)']]],
  ['instagram', 'Instagram Business', [['igUserId', 'Instagram user ID (auto-filled if linked to the Page)'], ['clientId', 'Meta app ID'], ['clientSecret', 'Meta app secret'], ['accessToken', 'Access token (manual fallback)']]],
  ['linkedin', 'LinkedIn', [['authorUrn', 'Author URN (auto-filled on sign-in)'], ['clientId', 'LinkedIn OAuth client ID'], ['clientSecret', 'LinkedIn OAuth client secret'], ['accessToken', 'Access token (manual fallback)']]],
  ['gmail', 'Gmail (send email)', [['to', 'Recipient email(s), comma-separated'], ['clientId', 'Google OAuth client ID'], ['clientSecret', 'Google OAuth client secret'], ['accessToken', 'Access token (manual fallback)']]],
];
const OAUTH = { gmail: ['google', 'Sign in with Google'], linkedin: ['linkedin', 'Sign in with LinkedIn'], facebook: ['facebook', 'Sign in with Facebook'], instagram: ['facebook', 'Sign in with Facebook'] };
const MEDIA = [
  ['imageProvider', 'Image provider', [['auto', 'Auto (first configured key)'], ['gemini', 'Gemini (Imagen)'], ['openai', 'OpenAI (gpt-image-1)']]],
  ['videoProvider', 'Video provider', [['auto', 'Auto'], ['gemini', 'Gemini (Veo)']]],
];

export default function Settings({ settings, providers, reload }) {
  const [s, setS] = useState(() => structuredClone(settings));
  const [msg, setMsg] = useState({});
  const [saved, setSaved] = useState(false);

  const model = (k, f) => (e) => setS({ ...s, models: { ...s.models, [k]: { ...s.models[k], [f]: e.target.value } } });
  const social = (k, f) => (e) => setS({ ...s, social: { ...s.social, [k]: { ...s.social[k], [f]: e.target.value } } });
  const stage = (k) => (e) => setS({ ...s, pipeline: { ...s.pipeline, [k]: e.target.value } });
  const media = (k) => (e) => setS({ ...s, media: { ...s.media, [k]: e.target.value } });

  async function save() { await api.put('/api/settings', s); await reload(); setSaved(true); setTimeout(() => setSaved(false), 1800); }
  async function test(key, url) {
    setMsg((m) => ({ ...m, [key]: 'Testing…' }));
    try { await save(); const r = await api.post(url); setMsg((m) => ({ ...m, [key]: `OK ${r.message || r.reply || ''}` })); }
    catch (e) { setMsg((m) => ({ ...m, [key]: `Failed: ${e.message}` })); }
  }

  return (
    <div className="stack">
      <div className="row between">
        <h1>Accounts &amp; Models</h1>
        <div className="row">{saved && <span className="pill live">Saved</span>}<button className="primary" onClick={save}>Save settings</button></div>
      </div>

      <section className="card">
        <h2>AI models</h2>
        <p className="muted small">Keys are stored on this machine only and shown masked. You can also set them in server/.env.</p>
        {MODELS.map(([k, label]) => (
          <div key={k} className="grid3">
            <div><b>{label}</b><div className="small muted">{providers.find((p) => p.name === k)?.configured ? 'Key set' : 'No key'}</div></div>
            <input type="password" autoComplete="off" placeholder="API key" value={s.models[k].apiKey} onChange={model(k, 'apiKey')} />
            <input placeholder="Model name" value={s.models[k].model} onChange={model(k, 'model')} />
            <div className="row"><button className="ghost" onClick={() => test(k, `/api/providers/${k}/test`)}>Test</button><span className="small muted">{msg[k]}</span></div>
          </div>
        ))}
      </section>

      <section className="card">
        <h2>Which model does which job?</h2>
        <p className="muted small">Mix and match, e.g. a fast model drafts and a stronger one reviews. If a model fails, the agent automatically falls back to another configured one. Choose Mock to try the app with no keys.</p>
        <div className="row wrap">
          {STAGES.map(([k, label]) => (
            <label key={k}>{label}
              <select value={s.pipeline[k]} onChange={stage(k)}>
                {[...MODELS.map(([m]) => m), 'mock'].map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>Media generation</h2>
        <p className="muted small">Powers the "Generate image / video" buttons on posts. Files are stored locally under server/data/media. Video needs a Gemini key (Veo, paid API tier).</p>
        <div className="grid2">
          {MEDIA.map(([k, label, opts]) => (
            <label key={k}>{label}
              <select value={s.media[k]} onChange={media(k)}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </label>
          ))}
          <label>Image model<input value={s.media.imageModel || ''} onChange={media('imageModel')} placeholder="imagen-4.0-generate-001" /></label>
          <label>Video model<input value={s.media.videoModel || ''} onChange={media('videoModel')} placeholder="veo-3.0-generate-preview" /></label>
        </div>
      </section>

      <section className="card">
        <h2>Social accounts</h2>
        <label className="check big">
          <input type="checkbox" checked={s.social.dryRun} onChange={(e) => setS({ ...s, social: { ...s.social, dryRun: e.target.checked } })} />
          Dry run (simulate publishing, nothing is posted). Turn off only when you are ready to go live.
        </label>
        {SOCIAL.map(([k, label, fields]) => (
          <div key={k} className="social">
            <b>{label}</b>
            <div className="grid2">
              {fields.map(([f, fl]) => (
                <label key={f}>{fl}<input type={/token|secret/i.test(f) ? 'password' : 'text'} autoComplete="off" value={s.social[k][f]} onChange={social(k, f)} /></label>
              ))}
            </div>
            <div className="row"><button className="ghost" onClick={() => test(`s-${k}`, `/api/social/${k}/test`)}>Verify connection</button><span className="small muted">{msg[`s-${k}`]}</span></div>
            {OAUTH[k] && (
              <div className="row">
                <button className="ghost" onClick={async () => { await save(); window.location.href = `/api/auth/${OAUTH[k][0]}`; }}>{OAUTH[k][1]}</button>
                <span className="small muted">
                  {s.social[k].email || s.social[k].name ? `Connected as ${s.social[k].name || s.social[k].email}` : 'Save client ID + secret, then sign in.'}
                </span>
              </div>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
