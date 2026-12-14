# Marketing Agent

An agentic AI that markets your website or app on Facebook, Instagram and LinkedIn.
It reads your site, plans a strategy, writes platform-native posts, reviews its own work, and publishes only after you approve.

- **Multi-model:** Claude, ChatGPT (OpenAI), Groq, Gemini, plus an offline Mock. Pick a different model per stage (strategist, writer, critic). If one fails, the agent falls back to another configured model.
- **Multi-platform:** Facebook Page, Instagram Business, LinkedIn, Gmail (email).
- **Safe by default:** dry-run mode on, human approval required, server bound to localhost.
- **Media generation:** one click on any post generates an image (Imagen or gpt-image-1) or video (Gemini Veo) from the writer's image prompt. Files live in `server/data/media/`. Facebook and Gmail can publish/attach generated media directly; Instagram still needs a public image URL and LinkedIn posts stay text-only.
- **UI:** React app with Campaign, Posts, Accounts & Models, Prompts tabs.

## Run it

```bash
npm install
cp server/.env.example server/.env     # optional: add API keys here or in the UI
npm run dev                            # API :4000, UI http://localhost:5173
```

Production: `npm start` builds the UI and serves everything from http://localhost:4000.
Tests: `npm test`.

No keys? Leave the models on `mock` (Accounts & Models tab) to try the whole flow offline.

## How it works

```
Brief -> read_site tool -> Strategist -> Writer -> Critic (rewrites <8/10) -> Drafts
Drafts -> you edit / approve -> schedule or publish now -> Facebook / Instagram / LinkedIn
```

| Path | Purpose |
| --- | --- |
| `server/src/llm/` | Provider adapters (Anthropic, OpenAI, Groq, Gemini, mock) |
| `server/src/agent/` | Pipeline, prompts, site-reading tool |
| `server/src/social/` | Facebook, Instagram, LinkedIn, Gmail connectors |
| `server/src/scheduler.js` | Publishes scheduled posts (checks every 30s) |
| `web/src/pages/` | The four UI tabs |

## Connecting social accounts

Tokens are pasted in the UI (no OAuth flow yet). Use **Verify connection** to test each one.

- **Facebook:** either (a) **Sign in with Facebook** — create a Meta app at developers.facebook.com, add the *Facebook Login* product with redirect URI `http://localhost:4000/api/auth/facebook/callback`, paste the app ID + secret in the UI (or `META_CLIENT_ID`/`META_CLIENT_SECRET` in `server/.env`), and sign in (the Page ID and a long-lived Page token are filled automatically — one Meta app also fills **Instagram** below if the Page has a linked Business account); or (b) paste a Page ID plus Page access token with `pages_manage_posts` manually. Keep the app in Development mode — it works for your own account without App Review.
- **Instagram:** Business/Creator account linked to a Facebook Page. Sign in with Facebook (above) and the IG user ID + token are filled automatically, or paste an IG user ID plus token with `instagram_content_publish` manually. Every Instagram post needs a **public image URL**.
- **LinkedIn:** either (a) **Sign in with LinkedIn** — create a LinkedIn app at developer.linkedin.com, enable the "Share on LinkedIn" and "Sign In with LinkedIn using OpenID Connect" products, add redirect URL `http://localhost:4000/api/auth/linkedin/callback`, paste the client ID + secret in the UI (or set `LINKEDIN_CLIENT_ID`/`LINKEDIN_CLIENT_SECRET` in `server/.env`), and sign in (your author URN is filled in automatically); or (b) paste a token with `w_member_social` and the author URN manually, e.g. `urn:li:person:abc123`.
- **Gmail:** recipient email address(es), then either (a) **Sign in with Google** — create an OAuth *Web application* client in Google Cloud Console with authorized redirect URI `http://localhost:4000/api/auth/google/callback` (add the `127.0.0.1` variant if you open the app that way), paste the client ID + secret in the UI (or set `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` in `server/.env`), and click *Sign in with Google*; the app stores a refresh token and renews access itself; or (b) paste an access token with the `gmail.send` scope manually (e.g. from OAuth 2.0 Playground — those expire in ~1 hour). The email's subject comes from the first line of the post.

Turn **Dry run** off in the same tab only when you are ready to post for real.

## Notes

- Secrets are stored as plain JSON in `server/data/` (git-ignored). Fine for local use; encrypt or use a secret manager before hosting.
- There is no login. Do not expose the server to a network without adding auth.
- Default model names live in `server/src/store.js`; change them in the UI as new models ship.
- Next steps: OAuth connect buttons, image generation, analytics pull-back, more platforms (X, Threads).
