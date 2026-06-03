# AI News Feed — Handover Doc

## What This Is

A single-page AI and tech news aggregator with an editorial composer. The frontend (`index.html`) is a pure static HTML/CSS/JS app with no build step. The backend is a set of serverless API routes (`api/`) designed to run on Vercel, but portable to any Node.js serverless platform.

The app fetches news from 17 RSS feeds, uses Perplexity AI to curate and rank stories, and provides a composer that drafts posts for X or LinkedIn via Perplexity. Publishing to X and LinkedIn is handled server-side through OAuth.

---

## File Structure

```
ai-news-feed/
├── index.html           Frontend — full UI in one file
├── favicon.svg
├── package.json
├── .env.example         Required environment variables (copy to .env)
├── HANDOVER.md          This file
└── api/
    ├── feed.js          GET /api/feed — fetches, curates, and scores stories
    ├── draft.js         POST /api/draft — generates post drafts via Perplexity
    ├── publish.js       POST /api/publish — posts to X or LinkedIn
    └── _lib/
        ├── env.js       Environment variable loader (reads .env locally)
        ├── news.js      RSS fetching, parsing, scoring, Perplexity curation
        ├── x.js         X (Twitter) OAuth 1.0a signing and tweet creation
        └── linkedin.js  LinkedIn REST API — image upload and post creation
```

---

## What It Does

- Fetches news from **17 RSS feeds** across AI, Infra, Research, Markets, Tech, and Builders categories
- **Perplexity Discovery** — optionally finds fresh stories beyond the RSS set
- **Perplexity Curation** — ranks and scores the shortlist editorially
- **Composer** — three draft modes (Quick take, Market take, Detailed thread/post) for X or LinkedIn
- **One-click publish** — posts directly to X (with image upload) or LinkedIn (with image upload)
- **Media picker** — upload local images or videos to use as post media

---

## Environment Variables

Copy `.env.example` to `.env` and fill in your values before running locally or deploying.

| Variable | Required | Description |
|---|---|---|
| `PERPLEXITY_API_KEY` | Recommended | Perplexity API key for story curation and draft generation. Falls back to deterministic drafts if absent. |
| `X_OAUTH_CONSUMER_KEY` | For X posting | X developer app consumer key (API key) |
| `X_OAUTH_CONSUMER_SECRET` | For X posting | X developer app consumer secret |
| `X_OAUTH_ACCESS_TOKEN` | For X posting | X OAuth 1.0a access token |
| `X_OAUTH_ACCESS_TOKEN_SECRET` | For X posting | X OAuth 1.0a access token secret |
| `LINKEDIN_ACCESS_TOKEN` | For LinkedIn posting | LinkedIn OAuth 2.0 access token |
| `LINKEDIN_PERSON_URN` | For LinkedIn posting | LinkedIn person URN (`urn:li:person:XXXXXXXX`) |

---

## Key Technical Decisions

### RSS Fetching

RSS feeds are fetched server-side in `api/_lib/news.js` with direct `fetch()` calls. No CORS proxy is needed.

### Image Loading Strategy

- Article images are resolved server-side in `resolveImageForItem()` — tries RSS media tags first, then OG/Twitter metadata scraping, then a category-based generated fallback.
- The frontend hides images by default and shows them only when `img.onload` fires with `naturalWidth > 1`. No blank image blocks.

### Perplexity Integration

- **Discovery**: `discoverFreshStoriesWithPerplexity()` in `news.js` — finds up to 14 fresh stories beyond RSS
- **Curation**: `maybeCurateWithPerplexity()` in `news.js` — reranks and enriches the top 18 candidates
- **Drafting**: `api/draft.js` — generates two candidate drafts plus a thread for each story
- All three degrade gracefully if `PERPLEXITY_API_KEY` is not set

### X Publishing Flow

```
POST /api/publish { platform: "x" }
→ Download image from URL (or use inline base64)
→ Upload to Twitter media upload endpoint
→ Create tweet with media_id
→ Return tweetUrl
```

OAuth 1.0a signing is done in `api/_lib/x.js` using HMAC-SHA1.

### LinkedIn Publishing Flow

```
POST /api/publish { platform: "linkedin" }
→ Download image
→ POST to /rest/images?action=initializeUpload → get uploadUrl + imageUrn
→ PUT image buffer to uploadUrl
→ POST to /rest/posts with imageUrn
→ Return post URL from x-restli-id response header
```

### Thread Publishing (X)

Each thread post is sent sequentially. The first tweet gets the image. Subsequent tweets reply to the previous tweet's ID, forming a chain.

---

## RSS Sources (17 total)

| ID | Name | Category | Weight |
|---|---|---|---|
| openai | OpenAI | AI | 1.45 |
| anthropic | Anthropic | AI | 1.40 |
| google-ai | Google AI | AI | 1.15 |
| openai-research | OpenAI Research | Research | 1.18 |
| nvidia | NVIDIA | Infra | 1.18 |
| microsoft-ai | Microsoft AI | AI | 1.08 |
| google-cloud | Google Cloud | Infra | 1.02 |
| venturebeat-ai | VentureBeat AI | Markets | 1.02 |
| techcrunch | TechCrunch | Tech | 0.98 |
| mit | MIT Tech Review | Research | 0.98 |
| reuters-tech | Reuters Tech | Tech | 0.96 |
| ars | Ars Technica | Tech | 0.95 |
| aws-ml | AWS ML | Infra | 0.94 |
| verge | The Verge | Tech | 0.92 |
| wired | Wired | Tech | 0.88 |
| hugging-face | Hugging Face | AI | 1.05 |
| hn | Hacker News | Builders | 0.78 |

---

## Scoring Algorithm

Each RSS item gets a composite score:

```
score = sourceWeight + freshnessScore + keywordScore
```

- `freshnessScore`: linear decay from 1.0 (just published) to 0 (30 hours old)
- `keywordScore`: up to +0.28 for launch/release signals, +0.22 for model/agent keywords, etc.
- Perplexity-discovered items get a +0.35 bonus to surface genuinely fresh stories

---

## Draft Modes

| Mode | X | LinkedIn |
|---|---|---|
| `quick` | Under 220 chars, 1-2 sentences | 90-170 words |
| `market` | Under 240 chars, slightly longer take | 110-220 words |
| `thread` | 3-5 posts, each under 240 chars | Single long post up to 1200 chars |

---

## How to Deploy

Pure static frontend + Vercel serverless functions. Deploy with:

```bash
vercel --prod
```

Set environment variables in the Vercel dashboard under Settings > Environment Variables.

For local development:

```bash
cp .env.example .env
# Fill in .env values
npm install
vercel dev
```

---

## Known Issues / Things to Improve

1. Some RSS image URLs are hotlink-protected — the fallback uses a generated placeholder image.
2. Perplexity discovery occasionally returns vague topics — prompt tuning can help.
3. No persistent storage — feed state resets on page reload (by design, pure static frontend).
4. LinkedIn image upload can fail for certain image formats; the fallback uses a generated placeholder.
5. X thread posting is sequential with no retry — a failed middle tweet leaves a partial thread.

---

## Architecture Overview

```
index.html
├── <style>          CSS (warm paper theme + LinkedIn blue variant, responsive)
├── <body>           Hero, stat cards, featured cards, composer panel, story grid
└── <script>
    ├── state{}      Single reactive state object
    ├── fetchFeed()  GET /api/feed -> updates featured + story grid
    ├── prepareDraft() POST /api/draft -> populates composer
    └── publishSelected() POST /api/publish -> posts to X or LinkedIn

api/
├── feed.js          Orchestrates RSS + Perplexity discovery + curation + image resolution
├── draft.js         Calls Perplexity sonar-pro for draft generation; falls back deterministically
└── publish.js       Handles X OAuth + media upload, or LinkedIn REST + image upload
```
