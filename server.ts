import express from 'express';
import path from 'path';
import { existsSync } from 'fs';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';

const execFileAsync = promisify(execFile);

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '16mb' }));

  app.get('/manifest.json', (_req, res, next) => {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    next();
  });

  app.get('/sw.js', (_req, res, next) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Service-Worker-Allowed', '/');
    res.setHeader('Cache-Control', 'no-cache');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  const DEFAULT_GITHUB_REPO = 'ngelektronik-netizen/Nebenkosten-APP';
  const DEFAULT_GITHUB_BRANCH = 'main';
  let githubStatusCache: {
    expiresAt: number;
    key: string;
    payload: Record<string, unknown>;
  } | null = null;

  app.get('/api/github-sync-status', async (_req, res) => {
    const checkedAt = new Date().toISOString();
    const hasLocalGit = existsSync(path.resolve(__dirname, '.git'));
    let branch: string | null = null;
    let localCommit: string | null = null;
    let localCommitMessage: string | null = null;
    let dirtyCount = 0;

    if (hasLocalGit) {
      try {
        const [brOut, shaOut, msgOut, stOut] = await Promise.all([
          execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: __dirname }),
          execFileAsync('git', ['rev-parse', '--short', 'HEAD'], { cwd: __dirname }),
          execFileAsync('git', ['log', '-1', '--pretty=%s'], { cwd: __dirname }),
          execFileAsync('git', ['status', '--porcelain'], { cwd: __dirname }),
        ]);
        branch = brOut.stdout.trim() || null;
        localCommit = shaOut.stdout.trim() || null;
        localCommitMessage = msgOut.stdout.trim().slice(0, 120) || null;
        dirtyCount = stOut.stdout
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean).length;
      } catch {
        // non-fatal git inspection fallback
      }
    }

    const rawRepo = (process.env.GITHUB_REPO || DEFAULT_GITHUB_REPO).trim();
    const rawBranch = (process.env.GITHUB_BRANCH || branch || DEFAULT_GITHUB_BRANCH).trim();
    const repoValid = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(rawRepo);
    const branchValid = /^[a-zA-Z0-9_./-]+$/.test(rawBranch);
    const token = (process.env.GITHUB_TOKEN || '').trim();
    const cacheKey = `${rawRepo}@${rawBranch}`;

    if (repoValid && branchValid) {
      if (
        !hasLocalGit &&
        githubStatusCache &&
        githubStatusCache.key === cacheKey &&
        Date.now() < githubStatusCache.expiresAt
      ) {
        return res.json({
          ...githubStatusCache.payload,
          checkedAt,
        });
      }

      try {
        const headers: Record<string, string> = {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'Nebenkosten_App-SyncCheck',
        };
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
        const apiUrl = `https://api.github.com/repos/${rawRepo}/commits/${encodeURIComponent(rawBranch)}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6000);
        const ghRes = await fetch(apiUrl, { headers, signal: controller.signal });
        clearTimeout(timer);

        if (!ghRes.ok) {
          if (githubStatusCache && githubStatusCache.key === cacheKey) {
            return res.json({
              ...githubStatusCache.payload,
              checkedAt,
            });
          }
          return res.json({
            checkedAt,
            hasLocalGit,
            remoteConfigured: true,
            repo: rawRepo,
            branch: rawBranch,
            localCommit,
            localCommitMessage,
            remoteCommit: null,
            remoteCommitMessage: null,
            remoteCommitDate: null,
            dirtyCount,
            state: ghRes.status === 403 || ghRes.status === 429 ? 'not_configured' : 'error',
            message:
              ghRes.status === 403 || ghRes.status === 429
                ? 'GitHub API-Limit erreicht · Firebase-Daten sind synchron'
                : ghRes.status === 404
                  ? 'GitHub-Repo privat oder nicht gefunden (GITHUB_TOKEN prüfen)'
                  : `GitHub API HTTP ${ghRes.status}`,
          });
        }

        const ghData = (await ghRes.json()) as {
          sha?: string;
          commit?: { message?: string; author?: { date?: string } };
        };
        const remoteCommit = ghData.sha ? ghData.sha.slice(0, 7) : null;
        const remoteCommitDate = ghData.commit?.author?.date || null;
        const remoteCommitMessage =
          ghData.commit?.message?.split('\n')[0]?.trim().slice(0, 120) || null;

        let state: 'synced' | 'local_changes' | 'out_of_sync' | 'remote_ok' = 'remote_ok';
        let message = remoteCommit
          ? `GitHub verbunden (${remoteCommit})`
          : 'GitHub erreichbar';

        if (hasLocalGit && localCommit && remoteCommit) {
          if (dirtyCount > 0) {
            state = 'local_changes';
            message = `${dirtyCount} ungesicherte lokale Änderungen`;
          } else if (localCommit === remoteCommit) {
            state = 'synced';
            message = `Synchronisiert (${localCommit})`;
          } else {
            state = 'out_of_sync';
            message = `Lokal ${localCommit} ≠ GitHub ${remoteCommit}`;
          }
        }

        const payload = {
          checkedAt,
          hasLocalGit,
          remoteConfigured: true,
          repo: rawRepo,
          branch: rawBranch,
          localCommit,
          localCommitMessage,
          remoteCommit,
          remoteCommitMessage,
          remoteCommitDate,
          dirtyCount,
          state,
          message,
        };
        githubStatusCache = {
          expiresAt: Date.now() + 30_000,
          key: cacheKey,
          payload,
        };
        return res.json(payload);
      } catch (err) {
        if (githubStatusCache && githubStatusCache.key === cacheKey) {
          return res.json({
            ...githubStatusCache.payload,
            checkedAt,
          });
        }
        return res.json({
          checkedAt,
          hasLocalGit,
          remoteConfigured: true,
          repo: rawRepo,
          branch: rawBranch,
          localCommit,
          localCommitMessage,
          remoteCommit: null,
          remoteCommitMessage: null,
          remoteCommitDate: null,
          dirtyCount,
          state: 'error',
          message: err instanceof Error ? err.message : 'GitHub Check fehlgeschlagen',
        });
      }
    }

    return res.json({
      checkedAt,
      hasLocalGit,
      remoteConfigured: false,
      repo: null,
      branch: null,
      localCommit,
      localCommitMessage,
      remoteCommit: null,
      remoteCommitMessage: null,
      remoteCommitDate: null,
      dirtyCount,
      state: 'not_configured',
      message: 'Daten in Firebase synchron; Code-Sync via AI Studio GitHub-Panel',
    });
  });

  app.post('/api/analyze-rechnung', async (req, res) => {
    try {
      const { base64Data, mimeType } = req.body as {
        base64Data?: string;
        mimeType?: string;
      };

      if (!base64Data || !mimeType) {
        return res.status(400).json({
          error: 'Lütfen geçerli bir fatura fotoğrafı veya PDF yükleyin.',
        });
      }

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'Sunucuda GEMINI_API_KEY yapılandırılmamış.',
        });
      }

      const isPdf = mimeType === 'application/pdf';
      const mediaBlock = isPdf
        ? {
            type: 'document' as const,
            mime_type: 'application/pdf',
            data: base64Data,
          }
        : {
            type: 'image' as const,
            mime_type: mimeType,
            data: base64Data,
          };

      const prompt = `Analyze this German utility or municipal waste invoice / Abschlag / Jahresabrechnung (Rechnung) for a 3-apartment residential building at Pastor-Löh-Str. 37 in Burscheid, Germany.
Extract the exact billing details carefully:
1. provider: Utility company name (e.g., "Belkaw", "TWB", "Stadtwerke Burscheid", "BAV", or whatever appears on the bill).
2. category: Match to one of:
   - "abwasser" (wastewater / TWB)
   - "gas" (natural gas / Belkaw)
   - "hauptwasser" (fresh water / Stadtwerke)
   - "haushaltgebuehr" (waste household base fee / Haushaltgebühr)
   - "papiertonne" (paper bin 240 L)
   - "restmuell120" (residual waste 120 L)
   - "restmuell240" (residual waste 240 L)
   - "other" (any other utility item)
3. label: Short clean German line item label (e.g., "Gas", "Abwasser", "Hauptwasser", "Haushaltgebühr").
4. documentType:
   - "monthly_abschlag" if it is a monthly advance payment (Monatlicher Abschlag)
   - "quarterly" if it is a quarterly / 3-month municipal or waste bill (Quartalszahlung / Grundbesitzabgaben)
   - "guthaben" if the annual statement shows a credit/refund (Guthaben)
   - "nachzahlung" if the annual statement shows an additional payment due (Nachzahlung)
5. amount: Positive numeric EUR amount (e.g. 974.00, 174.00, 5081.67). Use dot as decimal separator. If monthly Abschlag, give the monthly amount.
6. year: Four-digit billing year (integer, e.g. 2024, 2025, 2026). Default to current year if unclear.
7. kundennummer: Customer number / Vertragskontonummer / Kassenzeichen if visible, else "".
8. iban: IBAN of the provider if visible (formatted cleanly), else "".
9. billingPeriod: Period text if visible (e.g. "01.01.2025 - 31.12.2025"), else "".
10. summary: Short 1-sentence summary in Turkish explaining what was detected on the invoice.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: [
          mediaBlock,
          {
            type: 'text',
            text: prompt,
          },
        ],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              provider: { type: 'string' },
              category: {
                type: 'string',
                enum: [
                  'abwasser',
                  'gas',
                  'hauptwasser',
                  'haushaltgebuehr',
                  'papiertonne',
                  'restmuell120',
                  'restmuell240',
                  'other',
                ],
              },
              label: { type: 'string' },
              documentType: {
                type: 'string',
                enum: ['monthly_abschlag', 'quarterly', 'guthaben', 'nachzahlung'],
              },
              amount: { type: 'number' },
              year: { type: 'integer' },
              kundennummer: { type: 'string' },
              iban: { type: 'string' },
              billingPeriod: { type: 'string' },
              summary: { type: 'string' },
            },
            required: [
              'provider',
              'category',
              'label',
              'documentType',
              'amount',
              'year',
              'kundennummer',
              'iban',
              'billingPeriod',
              'summary',
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return res.status(502).json({
          error: 'Fatura okunamadı. Lütfen daha net bir fotoğraf yükleyin.',
        });
      }

      const parsed = JSON.parse(rawText);
      return res.json(parsed);
    } catch (error) {
      console.error('Analyze Rechnung error:', error);
      const message =
        error instanceof Error ? error.message : 'Fatura analizi sırasında hata oluştu.';
      return res.status(500).json({ error: message });
    }
  });

  app.post('/api/burscheid-waste', async (req, res) => {
    try {
      const { year, street } = req.body as { year?: number; street?: string };
      const targetYear = year || new Date().getFullYear();
      const targetStreet = street || 'Pastor-Löh-Straße';

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'Sunucuda GEMINI_API_KEY yapılandırılmamış.',
        });
      }

      const searchInteraction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `Search for the official BAV (Bergischer Abfallwirtschaftsverband) waste collection schedule (Abfuhrkalender) for Stadt Burscheid, ${targetStreet} in year ${targetYear}. Find what Abfuhrbezirk or collection weekdays apply to Pastor-Löh-Straße in Burscheid for Restmüll, Biotonne, Papiertonne, and Gelber Sack / Gelbe Tonne, and list any specific ${targetYear} collection dates or rules found on bavweb.de or burscheid.de.`,
        tools: [{ type: 'google_search' }],
        store: false,
      });

      const sources: Array<{ url: string; title?: string }> = [];
      for (const step of searchInteraction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url) {
                  if (!sources.some((s) => s.url === ann.url)) {
                    sources.push({ url: ann.url, title: ann.title });
                  }
                }
              }
            }
          }
        }
      }

      const searchSummary = searchInteraction.output_text || '';

      const structuredInteraction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `Based on this search result about Stadt Burscheid (${targetStreet}) waste collection for ${targetYear}:
---
${searchSummary}
---
Determine the collection weekday pattern (e.g., Monday=1, Tuesday=2, Wednesday=3, Thursday=4, Friday=5) and intervals for Restmüll, Biotonne, Papiertonne, and Gelber Sack in Burscheid (${targetStreet}). If exact dates were found in the search text, include them; otherwise infer the exact weekday pattern stated in the search result (or standard Burscheid BAV rhythm if only district/city info was found) and clearly indicate in "note" whether exact dates were verified or an ICS download from BAV is recommended for exact street-level dates.
Respond in JSON.`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              exactDatesFound: { type: 'boolean' },
              note: { type: 'string' },
              restmuellWeekday: { type: 'integer' },
              biotonneWeekday: { type: 'integer' },
              gelberSackWeekday: { type: 'integer' },
              papiertonneWeekday: { type: 'integer' },
              specificDates: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    date: { type: 'string' },
                    type: {
                      type: 'string',
                      enum: ['restmuell', 'biotonne', 'papiertonne', 'gelber_sack'],
                    },
                  },
                  required: ['date', 'type'],
                },
              },
            },
            required: [
              'exactDatesFound',
              'note',
              'restmuellWeekday',
              'biotonneWeekday',
              'gelberSackWeekday',
              'papiertonneWeekday',
              'specificDates',
            ],
          },
        },
      });

      const structured = JSON.parse(structuredInteraction.output_text || '{}');

      return res.json({
        ...structured,
        rawInfo: searchSummary,
        sources,
        bavPortalUrl:
          'https://www.bavweb.de/Abfuhrkalender-und-Service/Abfuhrkalender/',
      });
    } catch (error) {
      console.error('Burscheid waste fetch error:', error);
      const message =
        error instanceof Error ? error.message : 'Burscheid çöp takvimi alınamadı.';
      return res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
