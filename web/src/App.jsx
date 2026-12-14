import React, { useEffect, useState, useCallback } from 'react';
import { api } from './api.js';
import Campaign from './pages/Campaign.jsx';
import Posts from './pages/Posts.jsx';
import Settings from './pages/Settings.jsx';
import Prompts from './pages/Prompts.jsx';

const TABS = [
  ['campaign', 'Campaign'],
  ['posts', 'Posts'],
  ['settings', 'Accounts & Models'],
  ['prompts', 'Prompts'],
];
const ICONS = {
  campaign: <path d="M3 11l18-7-7 18-2.5-7.5L3 11z" />,
  posts: <><path d="M8 6h12M8 12h12M8 18h12" /><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01" strokeWidth="3.5" /></>,
  settings: <><path d="M4 8h8M20 8h0M4 16h2M10 16h10" /><circle cx="17" cy="8" r="2.2" /><circle cx="7.5" cy="16" r="2.2" /></>,
  prompts: <path d="M5 5l6 6-6 6M13 19h6" />,
};
const Icon = ({ children }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);

export default function App() {
  const [tab, setTab] = useState(() => new URLSearchParams(window.location.search).get('tab') || 'campaign');
  const [products, setProducts] = useState([]);
  const [productId, setProductId] = useState('');
  const [settings, setSettings] = useState(null);
  const [providers, setProviders] = useState([]);

  const load = useCallback(async () => {
    const [p, s, pr] = await Promise.all([api.get('/api/products'), api.get('/api/settings'), api.get('/api/providers')]);
    setProducts(p); setSettings(s); setProviders(pr);
    setProductId((cur) => (p.some((x) => x.id === cur) ? cur : p[0]?.id || ''));
  }, []);
  useEffect(() => { load().catch(() => {}); }, [load]);

  const product = products.find((p) => p.id === productId);
  const shared = { products, product, productId, setProductId, settings, providers, reload: load, go: setTab };

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><span className="dot" />Marketing Agent</div>
        <nav>
          {TABS.map(([k, label]) => (
            <button key={k} className={tab === k ? 'nav on' : 'nav'} onClick={() => setTab(k)}><Icon>{ICONS[k]}</Icon>{label}</button>
          ))}
        </nav>
        <div className="side-foot">
          {settings?.social.dryRun
            ? <span className="pill warn">Dry run: nothing is posted</span>
            : <span className="pill live">Live publishing ON</span>}
          <div className="muted small">Models ready: {providers.filter((p) => p.configured && p.name !== 'mock').map((p) => p.name).join(', ') || 'none (using Mock)'}</div>
        </div>
      </aside>
      <main className="main">
        {!settings ? <p className="muted">Connecting to the API…</p> : (
          <>
            {tab === 'campaign' && <Campaign {...shared} />}
            {tab === 'posts' && <Posts {...shared} />}
            {tab === 'settings' && <Settings {...shared} />}
            {tab === 'prompts' && <Prompts {...shared} />}
          </>
        )}
      </main>
    </div>
  );
}
