# Cloudflare deployment — Nebenkosten-APP

Cloudflare project settings:
- Framework preset: **None**
- Root directory: `/`
- Build command: `npm run build`
- Build output directory: `dist`
- `wrangler.jsonc` defines the Worker and static assets; do not set a separate deploy command in the dashboard build field.

Required Worker secret (Workers & Pages → nebenkosten-app → Settings → Variables and Secrets):
- `GEMINI_API_KEY`: Google AI Studio API key (mark as Secret).

Optional Worker variables:
- `GITHUB_REPO`: `ngelektronik-netizen/Nebenkosten-APP`
- `GITHUB_BRANCH`: `main`
- `GITHUB_TOKEN`: optional GitHub token (Secret), only if the repository is private or API limits require it.

The `public/_redirects` catch-all rewrite was removed. It conflicted with Cloudflare's Single Page Application asset fallback and caused the reported `Infinite loop detected` deployment error.

Firebase client configuration is preserved. After deployment, add the final `*.workers.dev` hostname (and any custom domain) to Firebase Authentication authorized domains and the Google OAuth authorized JavaScript origins.

The Express development server (`server.ts`) remains in the repository for the existing local workflow. Cloudflare runs `worker.ts` instead.
