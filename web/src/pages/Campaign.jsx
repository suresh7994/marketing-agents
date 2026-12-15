import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

const PLATFORMS = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['linkedin', 'LinkedIn'], ['gmail', 'Gmail (email)']];
const EMPTY = { name: '', url: '', description: '', audience: '', tone: 'Friendly, clear, confident', goal: 'Get more sign-ups', language: 'English', platforms: ['linkedin', 'facebook', 'instagram'] };

export default function Campaign({ products, product, productId, setProductId, reload, go }) {
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState(false);
  const [count, setCount] = useState(1);
  const [run, setRun] = useState(null);
  const [err, setErr] = useState('');
  const timer = useRef();

  useEffect(() => () => clearInterval(timer.current), []);
  useEffect(() => { if (product && editing) setForm({ ...EMPTY, ...product }); }, [productId, editing]); // eslint-disable-line

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const togglePlat = (p) => setForm({ ...form, platforms: form.platforms.includes(p) ? form.platforms.filter((x) => x !== p) : [...form.platforms, p] });

  async function save(e) {
    e.preventDefault(); setErr('');
    try {
      const saved = editing && product ? await api.put(`/api/products/${product.id}`, form) : await api.post('/api/products', form);
      await reload(); setProductId(saved.id); setEditing(false); setForm(EMPTY);
    } catch (x) { setErr(x.message); }
  }

  async function generate() {
    setErr(''); setRun({ status: 'running', steps: [] });
    try {
      const { runId } = await api.post(`/api/products/${productId}/generate`, { count: Number(count), platforms: product.platforms });
      clearInterval(timer.current);
      timer.current = setInterval(async () => {
        const r = await api.get(`/api/runs/${runId}`).catch(() => null);
        if (!r) return;
        setRun(r);
        if (r.status !== 'running') { clearInterval(timer.current); }
      }, 1200);
    } catch (x) { setErr(x.message); setRun(null); }
  }

  async function remove() {
    if (!confirm(`Delete "${product.name}" and all its posts?`)) return;
    await api.del(`/api/products/${product.id}`); setRun(null); reload();
  }

  const showForm = editing || products.length === 0;

  return (
    <div className="stack">
      <h1>Campaign</h1>
      <p className="muted">Describe your product once. The agent reads your site, plans a strategy, writes platform-specific posts and reviews them. You approve before anything is published.</p>

      {products.length > 0 && !showForm && productId && (
        <div className="card product-card">
          <div className="row between">
            <select className="product-select" value={productId} onChange={(e) => { setProductId(e.target.value); setRun(null); }}>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <div className="row">
              <button className="ghost" onClick={() => { setEditing(true); setForm({ ...EMPTY, ...product }); }}>Edit</button>
              <button className="ghost" onClick={() => { setEditing(false); setForm(EMPTY); setProductId(''); }}>+ New product</button>
              <button className="ghost danger" onClick={remove}>Delete</button>
            </div>
          </div>
          {product && (
            <>
              <p className="prod-desc">{product.description}</p>
              {product.url && <a className="prod-link" href={product.url} target="_blank" rel="noreferrer">{product.url}</a>}
              <div className="plat-row">{product.platforms.map((p) => <span key={p} className={`plat ${p}`}>{p}</span>)}</div>
              <div className="gen-row">
                <label className="inline">Posts per platform
                  <input type="number" min="1" max="10" value={count} onChange={(e) => setCount(e.target.value)} style={{ width: 70 }} />
                </label>
                <button className="primary gen-btn" disabled={run?.status === 'running'} onClick={generate}>
                  {run?.status === 'running' ? 'Agent working…' : 'Generate posts'}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {(showForm || !productId) && (
        <form className="card grid" onSubmit={save}>
          <h2>{editing ? 'Edit product' : 'New product'}</h2>
          <label>Name<input required value={form.name} onChange={set('name')} placeholder="GharThikana" /></label>
          <label>Website or store link<input value={form.url} onChange={set('url')} placeholder="https://example.com" /></label>
          <label className="wide">What is it?<textarea required rows={3} value={form.description} onChange={set('description')} placeholder="One or two sentences: what it does and who it helps." /></label>
          <label>Target audience<input value={form.audience} onChange={set('audience')} placeholder="Students and young professionals looking for rooms" /></label>
          <label>Brand voice<input value={form.tone} onChange={set('tone')} /></label>
          <label>Goal<input value={form.goal} onChange={set('goal')} /></label>
          <label>Language<input value={form.language} onChange={set('language')} /></label>
          <div className="wide">
            <div className="lbl">Platforms</div>
            <div className="plat-picks">
              {PLATFORMS.map(([k, l]) => (
                <button type="button" key={k} className={`plat-pick ${k} ${form.platforms.includes(k) ? 'on' : ''}`} onClick={() => togglePlat(k)}>{l}</button>
              ))}
            </div>
          </div>
          <div className="wide row">
            <button className="primary" type="submit">{editing ? 'Save changes' : 'Create product'}</button>
            {products.length > 0 && <button type="button" className="ghost" onClick={() => { setEditing(false); setForm(EMPTY); reload(); }}>Cancel</button>}
          </div>
        </form>
      )}

      {err && <div className="alert">{err}</div>}

      {run && (
        <div className="card">
          <h2>Agent run <span className={`pill ${run.status}`}>{run.status}</span></h2>
          <ol className="steps">
            {run.steps.map((s, i) => (
              <li key={i} className={s.status}>
                <b>{s.name}</b> <span className="step-prov">{s.provider}</span>
                <span className="muted small"> · {s.status}{s.ms ? ` · ${(s.ms / 1000).toFixed(1)}s` : ''}</span>
                {s.detail && <div className="small muted">{s.detail}</div>}
              </li>
            ))}
          </ol>
          {run.error && <div className="alert">{run.error}</div>}
          {run.status === 'done' && (
            <div className="row"><span>{run.postIds.length} drafts created.</span><button className="primary" onClick={() => go('posts')}>Review posts</button></div>
          )}
        </div>
      )}
    </div>
  );
}
