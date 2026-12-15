import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';

const LIMITS = { facebook: 63000, instagram: 2200, linkedin: 3000, gmail: 5000 };
const toLocalInput = (iso) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');

export default function Posts({ products, productId, setProductId }) {
  const [posts, setPosts] = useState([]);
  const [err, setErr] = useState('');
  const [composing, setComposing] = useState(false);

  const load = useCallback(() => api.get(`/api/posts${productId ? `?productId=${productId}` : ''}`).then(setPosts).catch((e) => setErr(e.message)), [productId]);
  useEffect(() => { load(); }, [load]);

  const replace = (p) => setPosts((all) => all.map((x) => (x.id === p.id ? p : x)));

  return (
    <div className="stack">
      <div className="row between">
        <h1>Posts</h1>
        <div className="row">
          <select value={productId} onChange={(e) => setProductId(e.target.value)}>
            <option value="">All products</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button className="primary" onClick={() => setComposing((c) => !c)}>{composing ? 'Close' : '+ New post'}</button>
        </div>
      </div>
      {err && <div className="alert" onClick={() => setErr('')}>{err}</div>}
      {composing && (
        <NewPostCard
          productId={productId}
          onError={setErr}
          onCreated={(p) => { setPosts((a) => [p, ...a]); setComposing(false); }}
        />
      )}
      {posts.length === 0 && !composing && <p className="muted">No posts yet. Generate some from the Campaign tab.</p>}
      <div className="posts">
        {posts.map((p) => <PostCard key={p.id} post={p} onChange={replace} onRemove={() => setPosts((a) => a.filter((x) => x.id !== p.id))} onError={setErr} />)}
      </div>
    </div>
  );
}

function NewPostCard({ productId, onError, onCreated }) {
  const [platform, setPlatform] = useState('linkedin');
  const [text, setText] = useState('');
  const [tags, setTags] = useState('');
  const [img, setImg] = useState('');
  const [busy, setBusy] = useState(false);
  const over = text.length > LIMITS[platform];

  async function create() {
    setBusy(true); onError('');
    try {
      const post = await api.post('/api/posts', {
        platform, text, productId: productId || null, imageUrl: img,
        hashtags: tags.split(/\s+/).filter(Boolean),
      });
      onCreated(post);
    } catch (e) { onError(e.message); setBusy(false); }
  }

  return (
    <article className="card post compose">
      <header className="row between">
        <div className="row">
          <span className="muted small">New post for</span>
          <div className="seg">
            {Object.keys(LIMITS).map((p) => (
              <button key={p} type="button" className={platform === p ? 'on' : ''} onClick={() => setPlatform(p)}>{p}</button>
            ))}
          </div>
        </div>
        <span className={over ? 'small alert-text' : 'muted small'}>{text.length}/{LIMITS[platform]}</span>
      </header>
      <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={platform === 'gmail' ? 'Subject: your subject line&#10;&#10;Write the post…' : 'Write the post…'} autoFocus />
      <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="#hashtags separated by spaces" />
      <input value={img} onChange={(e) => setImg(e.target.value)} placeholder={platform === 'instagram' ? 'Public image URL (required for Instagram)' : 'Public image URL (optional)'} />
      <footer className="row">
        <button className="primary" disabled={busy || !text.trim() || over || (platform === 'instagram' && !img)} onClick={create}>{busy ? 'Creating…' : 'Create draft'}</button>
        <span className="muted small">Saved as a draft — approve it like any generated post.</span>
      </footer>
    </article>
  );
}

function PostCard({ post, onChange, onRemove, onError }) {
  const [text, setText] = useState(post.text);
  const [tags, setTags] = useState((post.hashtags || []).join(' '));
  const [img, setImg] = useState(post.imageUrl || '');
  const [when, setWhen] = useState(toLocalInput(post.scheduledAt));
  const [busy, setBusy] = useState('');
  const locked = post.status === 'published';
  const dirty = text !== post.text || tags !== (post.hashtags || []).join(' ') || img !== (post.imageUrl || '');
  const needsImg = post.platform === 'instagram' && !img;

  async function act(name, fn) {
    setBusy(name); onError('');
    try { const out = await fn(); if (out) { onChange(out); setText(out.text); setTags((out.hashtags || []).join(' ')); setImg(out.imageUrl || ''); setWhen(toLocalInput(out.scheduledAt)); } }
    catch (e) { onError(e.message); } finally { setBusy(''); }
  }
  const body = (extra = {}) => ({ text, hashtags: tags.split(/\s+/).filter(Boolean), imageUrl: img, ...extra });
  const save = (extra) => api.patch(`/api/posts/${post.id}`, body(extra));

  async function genMedia(type) {
    setBusy(type); onError('');
    try {
      await api.post(`/api/posts/${post.id}/media`, { type });
      const t = setInterval(async () => {
        const p = await api.get(`/api/posts/${post.id}`).catch(() => null);
        if (p && (p.mediaUrl || p.mediaError)) {
          clearInterval(t); onChange(p); setBusy('');
          if (p.mediaError) onError(p.mediaError);
        }
      }, 3000);
      setTimeout(() => { clearInterval(t); setBusy(''); }, 7 * 60 * 1000);
    } catch (e) { onError(e.message); setBusy(''); }
  }

  return (
    <article className="card post">
      <header className="row between">
        <div className="row">
          <span className={`plat ${post.platform}`}>{post.platform}</span>
          <span className={`pill ${post.status}`}>{post.status}{post.dryRun && post.status === 'published' ? ' (dry run)' : ''}</span>
          {typeof post.score === 'number' && <span className="muted small">score {post.score}/10</span>}
          {post.day && <span className="muted small">day {post.day}</span>}
        </div>
        <span className="muted small">{text.length}/{LIMITS[post.platform]}</span>
      </header>

      <textarea rows={7} value={text} disabled={locked} onChange={(e) => setText(e.target.value)} />
      <input value={tags} disabled={locked} onChange={(e) => setTags(e.target.value)} placeholder="#hashtags separated by spaces" />
      <input value={img} disabled={locked} onChange={(e) => setImg(e.target.value)} placeholder={post.platform === 'instagram' ? 'Public image URL (required for Instagram)' : 'Public image URL (optional)'} />
      {post.imagePrompt && <div className="small muted">Image idea: {post.imagePrompt}</div>}
      {post.mediaUrl && (post.mediaType === 'video'
        ? <video className="media" src={post.mediaUrl} controls />
        : <img className="media" src={post.mediaUrl} alt="Generated media" />)}
      {post.mediaError && <div className="alert">{post.mediaError}</div>}
      {post.notes && <div className="small muted">Reviewer notes: {post.notes}</div>}
      {post.error && <div className="alert">{post.error}</div>}
      {post.status === 'published' && <div className="small muted">Published {new Date(post.publishedAt).toLocaleString()} · id {post.platformPostId}</div>}

      {!locked && (
        <footer className="row wrap">
          {dirty && <button disabled={!!busy} onClick={() => act('save', () => save())}>Save edits</button>}
          {post.status === 'draft' && <button className="primary" disabled={!!busy || needsImg} title={needsImg ? 'Add an image URL first' : ''} onClick={() => act('approve', () => save({ status: 'approved' }))}>Approve</button>}
          {post.status !== 'draft' && <button className="ghost" disabled={!!busy} onClick={() => act('unapprove', () => save({ status: 'draft' }))}>Back to draft</button>}
          {post.status !== 'draft' && (
            <>
              <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} style={{ width: 'auto' }} />
              <button disabled={!!busy || !when} onClick={() => act('schedule', () => save({ status: 'scheduled', scheduledAt: new Date(when).toISOString() }))}>Schedule</button>
              <button className="primary" disabled={!!busy} onClick={() => act('publish', async () => { if (dirty) await save(); return api.post(`/api/posts/${post.id}/publish`); })}>{busy === 'publish' ? 'Publishing…' : 'Publish now'}</button>
            </>
          )}
          <button className="ghost" disabled={!!busy} onClick={() => { const i = prompt('How should the agent rewrite this? (e.g. "shorter, add a question")'); if (i) act('rewrite', () => api.post(`/api/posts/${post.id}/regenerate`, { instruction: i })); }}>{busy === 'rewrite' ? 'Rewriting…' : 'Rewrite with AI'}</button>
          <button className="ghost" disabled={!!busy} onClick={() => genMedia('image')}>{busy === 'image' ? 'Generating image…' : post.mediaUrl && post.mediaType === 'image' ? 'Regenerate image' : 'Generate image'}</button>
          <button className="ghost" disabled={!!busy} onClick={() => genMedia('video')}>{busy === 'video' ? 'Generating video… (can take minutes)' : post.mediaType === 'video' && post.mediaUrl ? 'Regenerate video' : 'Generate video'}</button>
          <button className="ghost danger" disabled={!!busy} onClick={async () => { await api.del(`/api/posts/${post.id}`); onRemove(); }}>Delete</button>
        </footer>
      )}
    </article>
  );
}
