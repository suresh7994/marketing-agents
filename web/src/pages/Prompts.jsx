import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';

const LABELS = { strategist: 'Strategist', writer: 'Writer', critic: 'Critic', rewrite: 'Rewrite' };

export default function Prompts({ product }) {
  const [data, setData] = useState(null);
  const [edit, setEdit] = useState({});
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => { api.get('/api/prompts').then((d) => { setData(d); setEdit(d.prompts); }); }, []);

  const master = useMemo(() => {
    if (!data) return '';
    const p = product || {};
    const plats = p.platforms?.length ? p.platforms : ['facebook', 'instagram', 'linkedin', 'gmail'];
    const map = {
      product_name: p.name || '[product name]', url: p.url || '[website link]', description: p.description || '[what it is]',
      audience: p.audience || '[target audience]', tone: p.tone || '[brand voice]', goal: p.goal || '[goal]',
      language: p.language || 'English', platforms: plats.join(', '), days: 14, posts_per_platform: 3,
    };
    return data.master.replace(/\{\{(\w+)\}\}/g, (_, k) => map[k] ?? `{{${k}}}`);
  }, [data, product]);

  if (!data) return <p className="muted">Loading…</p>;

  async function save() { await api.put('/api/prompts', edit); setSaved(true); setTimeout(() => setSaved(false), 1500); }
  async function copy() { await navigator.clipboard.writeText(master); setCopied(true); setTimeout(() => setCopied(false), 1500); }

  return (
    <div className="stack">
      <h1>Prompts</h1>

      <section className="card">
        <div className="row between">
          <h2>Master marketing prompt</h2>
          <button className="primary" onClick={copy}>{copied ? 'Copied' : 'Copy prompt'}</button>
        </div>
        <p className="muted small">Ready to paste into Claude, ChatGPT, Gemini or Groq. {product ? `Filled in for "${product.name}".` : 'Create a product on the Campaign tab to fill in the blanks automatically.'}</p>
        <textarea className="mono" rows={24} readOnly value={master} />
      </section>

      <section className="card">
        <div className="row between">
          <h2>Agent system prompts</h2>
          <div className="row">{saved && <span className="pill live">Saved</span>}<button onClick={save}>Save changes</button></div>
        </div>
        <p className="muted small">These drive each stage of the in-app agent. Edit them to change how it behaves. Resetting a box to the default removes your override.</p>
        {Object.keys(LABELS).map((k) => (
          <label key={k}>{LABELS[k]}
            <textarea className="mono" rows={7} value={edit[k] || ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />
            <button type="button" className="ghost small" onClick={() => setEdit({ ...edit, [k]: data.defaults[k] })}>Reset to default</button>
          </label>
        ))}
      </section>
    </div>
  );
}
