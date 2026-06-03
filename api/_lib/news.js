const { getEnv } = require("./env");

// Add your Perplexity API key to .env as PERPLEXITY_API_KEY
const DEFAULT_PERPLEXITY_KEY = "";

const SOURCES = [
  { id: "openai", name: "OpenAI", category: "AI", url: "https://openai.com/news/rss.xml", weight: 1.45 },
  { id: "google-ai", name: "Google AI", category: "AI", url: "https://blog.google/technology/ai/rss/", weight: 1.15 },
  { id: "anthropic", name: "Anthropic", category: "AI", url: "https://www.anthropic.com/news/rss.xml", weight: 1.4 },
  { id: "hugging-face", name: "Hugging Face", category: "AI", url: "https://huggingface.co/blog/feed.xml", weight: 1.05 },
  { id: "microsoft-ai", name: "Microsoft AI", category: "AI", url: "https://blogs.microsoft.com/ai/feed/", weight: 1.08 },
  { id: "nvidia", name: "NVIDIA", category: "Infra", url: "https://blogs.nvidia.com/feed/", weight: 1.18 },
  { id: "openai-research", name: "OpenAI Research", category: "Research", url: "https://openai.com/research/rss.xml", weight: 1.18 },
  { id: "google-cloud", name: "Google Cloud", category: "Infra", url: "https://cloud.google.com/blog/products/ai-machine-learning/rss/", weight: 1.02 },
  { id: "mit", name: "MIT Tech Review", category: "Research", url: "https://www.technologyreview.com/topic/artificial-intelligence/feed/", weight: 0.98 },
  { id: "venturebeat-ai", name: "VentureBeat AI", category: "Markets", url: "https://venturebeat.com/category/ai/feed/", weight: 1.02 },
  { id: "aws-ml", name: "AWS ML", category: "Infra", url: "https://aws.amazon.com/blogs/machine-learning/feed/", weight: 0.94 },
  { id: "techcrunch", name: "TechCrunch", category: "Tech", url: "https://techcrunch.com/feed/", weight: 0.98 },
  { id: "verge", name: "The Verge", category: "Tech", url: "https://www.theverge.com/rss/index.xml", weight: 0.92 },
  { id: "ars", name: "Ars Technica", category: "Tech", url: "https://feeds.arstechnica.com/arstechnica/index/", weight: 0.95 },
  { id: "wired", name: "Wired", category: "Tech", url: "https://www.wired.com/feed/rss", weight: 0.88 },
  { id: "reuters-tech", name: "Reuters Tech", category: "Tech", url: "https://feeds.reuters.com/reuters/technologyNews", weight: 0.96 },
  { id: "hn", name: "Hacker News", category: "Builders", url: "https://news.ycombinator.com/rss", weight: 0.78 },
];

const FALLBACK_IMAGES = {
  AI: "https://placehold.co/1200x675/png?text=AI+move&bg=0b1020&fg=f4efe5",
  Infra: "https://placehold.co/1200x675/png?text=Infra+shift&bg=111827&fg=f4efe5",
  Research: "https://placehold.co/1200x675/png?text=Research+signal&bg=172033&fg=f4efe5",
  Markets: "https://placehold.co/1200x675/png?text=Market+signal&bg=1d1f28&fg=f4efe5",
  Tech: "https://placehold.co/1200x675/png?text=Tech+update&bg=0f1720&fg=f4efe5",
  Builders: "https://placehold.co/1200x675/png?text=Builder+signal&bg=151922&fg=f4efe5",
};

function decodeHtml(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x27;/gi, "'")
    .replace(/&#x2F;/gi, "/");
}

function stripHtml(value) {
  return decodeHtml(String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim());
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function pickTag(block, tags) {
  for (const tag of tags) {
    const open = escapeRegex(tag);
    const close = escapeRegex(tag.split(":").pop());
    const regex = new RegExp(`<${open}[^>]*>([\\s\\S]*?)<\\/${close}>`, "i");
    const match = block.match(regex);
    if (match?.[1]) {
      return stripHtml(match[1]);
    }
  }

  return "";
}

function pickAttr(block, tagNames, attr) {
  for (const tag of tagNames) {
    const open = escapeRegex(tag);
    const regex = new RegExp(`<${open}[^>]*\\s${attr}="([^"]+)"[^>]*>`, "i");
    const match = block.match(regex);
    if (match?.[1]) {
      return decodeHtml(match[1]);
    }
  }

  return "";
}

function splitEntries(xml) {
  const itemMatches = [...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)].map((match) => match[0]);
  if (itemMatches.length) {
    return itemMatches;
  }

  return [...xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)].map((match) => match[0]);
}

function normalizeUrl(url) {
  try {
    const parsed = new URL(url);
    parsed.hash = "";

    for (const key of [...parsed.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|mc_cid|mc_eid|ref|ref_src)/i.test(key)) {
        parsed.searchParams.delete(key);
      }
    }

    return parsed.toString();
  } catch {
    return url || "";
  }
}

function fallbackImageFor(item) {
  const label = encodeURIComponent(item.title.slice(0, 70).replace(/\s+/g, " "));
  const base =
    FALLBACK_IMAGES[item.category] ||
    "https://placehold.co/1200x675/png?text=AI+Feed&bg=121826&fg=f4efe5";

  return base.includes("text=") ? base.replace(/text=[^&]+/, `text=${label}`) : base;
}

function extractImage(block) {
  const direct = [
    pickAttr(block, ["media:thumbnail", "thumbnail"], "url"),
    pickAttr(block, ["media:content"], "url"),
    pickAttr(block, ["enclosure"], "url"),
  ].find(Boolean);

  if (direct) {
    return direct;
  }

  const description = pickTag(block, ["description", "content:encoded", "content", "summary"]);
  const imageMatch =
    description.match(/https?:\/\/[^\s"'<>]+\.(?:jpg|jpeg|png|webp|gif)/i) ||
    description.match(/<img[^>]+src="([^"]+)"/i);

  if (imageMatch?.[1]) {
    return imageMatch[1];
  }

  if (imageMatch?.[0]?.startsWith("http")) {
    return imageMatch[0];
  }

  return "";
}

function scoreItem(item) {
  const ageHours = Math.max(0, (Date.now() - new Date(item.date).getTime()) / 3600000 || 0);
  const freshness = Math.max(0, 30 - ageHours) / 30;
  const text = `${item.title} ${item.description}`.toLowerCase();

  const keywordBoosts = [
    [/launch|release|ship|roll out|announce|debut|introduc/, 0.28],
    [/model|agent|assistant|sonar|benchmark|reasoning|multimodal/, 0.22],
    [/funding|raise|valuat|acquire|acquisition|partnership|deal/, 0.16],
    [/chip|gpu|data center|inference|compute/, 0.18],
    [/open source|opensource|weights|repo|sdk|api/, 0.16],
    [/policy|regulat|antitrust|lawsuit|copyright/, 0.12],
  ];

  const keywordScore = keywordBoosts.reduce(
    (total, [pattern, score]) => total + (pattern.test(text) ? score : 0),
    0,
  );

  const sourceScore = item.weight ?? 0.8;
  return Number((sourceScore + freshness + keywordScore).toFixed(3));
}

function deriveWhyItMatters(item) {
  const text = `${item.title} ${item.description}`.toLowerCase();

  if (/funding|raise|valuat|acquire|acquisition|deal/.test(text)) {
    return "Capital is moving, which usually tells us where the next serious push is heading.";
  }

  if (/chip|gpu|data center|inference|compute/.test(text)) {
    return "Infra stories matter because product momentum usually follows whoever gets the compute edge.";
  }

  if (/open source|weights|repo|sdk|api/.test(text)) {
    return "Open releases tend to change who can build fast, not just who can demo well.";
  }

  if (/policy|regulat|lawsuit|copyright/.test(text)) {
    return "This is one of those stories that can quietly reshape the rules everyone builds under.";
  }

  if (/launch|release|announce|debut|ship/.test(text)) {
    return "Worth watching because launches only matter when they shift product behavior, distribution, or pricing.";
  }

  return "It stood out because it changes the product, market, or platform picture more than the average headline.";
}

function summarizeAngle(item) {
  const text = `${item.title} ${item.description}`.toLowerCase();

  if (/search|assistant|agent/.test(text)) return "Distribution";
  if (/gpu|chip|compute|inference/.test(text)) return "Infra";
  if (/funding|acquire|deal|valuation/.test(text)) return "Market signal";
  if (/open source|weights|api|sdk/.test(text)) return "Builder leverage";
  if (/lawsuit|policy|regulation|copyright/.test(text)) return "Power shift";
  return "Product shift";
}

function parseFeed(xml, source) {
  const entries = splitEntries(xml);

  return entries
    .slice(0, 16)
    .map((entry) => {
      const link = normalizeUrl(
        pickTag(entry, ["link"]) ||
          pickAttr(entry, ["link"], "href") ||
          pickAttr(entry, ["atom:link"], "href"),
      );

      if (!link) {
        return null;
      }

      const title = pickTag(entry, ["title"]) || "Untitled";
      const description = pickTag(entry, ["description", "summary", "content:encoded", "content"]).slice(0, 320);
      const normalizedTitle = title.replace(/\s+/g, " ").trim();
      const spammy = /promo code|coupon|free shipping|sale styles|deals?\b|shopping guide|best .*? deals/i.test(
        `${normalizedTitle} ${description}`,
      );
      const rawDate =
        pickTag(entry, ["pubDate", "published", "updated", "dc:date"]) || new Date().toISOString();
      const normalizedDate = new Date(rawDate);

      if (spammy) {
        return null;
      }

      return {
        id: link,
        link,
        title: normalizedTitle,
        description,
        date: Number.isNaN(normalizedDate.getTime())
          ? new Date().toISOString()
          : normalizedDate.toISOString(),
        image: extractImage(entry),
        source: source.name,
        sourceId: source.id,
        category: source.category,
        weight: source.weight,
      };
    })
    .filter(Boolean);
}

async function fetchText(url) {
  const response = await fetch(url, {
    headers: { "user-agent": "ai-feed/2.0 (+vercel)" },
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  return response.text();
}

async function fetchSources() {
  const settled = await Promise.allSettled(
    SOURCES.map(async (source) => {
      const xml = await fetchText(source.url);
      return parseFeed(xml, source);
    }),
  );

  const seen = new Set();
  const items = [];

  for (const result of settled) {
    if (result.status !== "fulfilled") {
      continue;
    }

    for (const item of result.value) {
      if (seen.has(item.link)) {
        continue;
      }

      seen.add(item.link);
      item.score = scoreItem(item);
      item.angle = summarizeAngle(item);
      item.whyItMatters = deriveWhyItMatters(item);
      items.push(item);
    }
  }

  items.sort((left, right) => right.score - left.score || new Date(right.date) - new Date(left.date));

  return items;
}

async function discoverFreshStoriesWithPerplexity(existingItems = []) {
  const apiKey =
    getEnv("PERPLEXITY_API_KEY") ||
    getEnv("PPLX_API_KEY") ||
    DEFAULT_PERPLEXITY_KEY;

  if (!apiKey) {
    return { items: [], usedPerplexityDiscovery: false };
  }

  const recentKnown = existingItems
    .slice(0, 12)
    .map((item) => ({
      title: item.title,
      source: item.source,
      url: item.link,
      date: item.date,
    }));

  try {
    const response = await fetch("https://api.perplexity.ai/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "sonar-pro",
        temperature: 0.1,
        max_tokens: 1800,
        messages: [
          {
            role: "system",
            content:
              "You are a real-time AI and tech news scout. Find the most important fresh stories from the last 24 hours, prioritizing company blogs, product launch pages, official announcements, Semafor Tech, Bloomberg Tech, Reuters Tech, TechCrunch, The Verge, Ars Technica, Wired, and serious AI trade coverage. Return strict JSON only. Do not include anything older than 24 hours unless it is clearly still the market-defining story right now.",
          },
          {
            role: "user",
            content: `Find 10 to 14 fresh AI or tech stories worth posting fast.\n\nRules:\n- Prefer stories from the last 24 hours\n- Prioritize product launches, model releases, funding moves, infra and chip news, policy shifts, and major platform changes\n- Avoid coupon pages, evergreen explainers, generic newsletters, opinion columns, and low-signal commentary\n- Include direct article URLs when possible\n- If a story is already covered below, only include it again if it is still one of the strongest live stories\n- Return a JSON array where each item is:\n{\n  "title": "...",\n  "url": "https://...",\n  "source": "...",\n  "publishedAt": "ISO date if known, else empty string",\n  "category": "AI | Infra | Research | Markets | Tech | Builders",\n  "description": "1 short factual sentence",\n  "whyNow": "1 short sentence on why it matters now",\n  "angle": "2 to 4 words"\n}\n\nCurrent shortlist context:\n${JSON.stringify(recentKnown, null, 2)}`,
          },
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(`Perplexity discovery ${response.status}`);
    }

    const data = await response.json();
    const raw = data?.choices?.[0]?.message?.content || "";
    const match = raw.match(/\[[\s\S]*\]/);
    if (!match) {
      throw new Error("Perplexity discovery returned no JSON array");
    }

    const discovered = JSON.parse(match[0]);
    const items = discovered
      .map((item, index) => {
        const link = normalizeUrl(String(item?.url || "").trim());
        if (!/^https?:\/\//i.test(link)) {
          return null;
        }

        const title = String(item?.title || "").replace(/\s+/g, " ").trim();
        if (!title) {
          return null;
        }

        const parsedDate = item?.publishedAt ? new Date(item.publishedAt) : null;
        const date = parsedDate && !Number.isNaN(parsedDate.getTime())
          ? parsedDate.toISOString()
          : new Date().toISOString();

        const candidate = {
          id: `discover:${link}`,
          link,
          title,
          description: String(item?.description || "").trim().slice(0, 320),
          date,
          image: "",
          source: String(item?.source || "Perplexity Discovery").trim(),
          sourceId: `discover-${index}`,
          category: ["AI", "Infra", "Research", "Markets", "Tech", "Builders"].includes(String(item?.category || "").trim())
            ? String(item.category).trim()
            : "Tech",
          weight: 1.08,
          angle: String(item?.angle || "").trim() || "Fresh signal",
          whyItMatters: String(item?.whyNow || "").trim() || "Fresh enough that getting the take out early matters.",
          discoveredBy: "perplexity",
        };
        candidate.score = Number((scoreItem(candidate) + 0.35).toFixed(3));
        return candidate;
      })
      .filter(Boolean);

    return {
      items,
      usedPerplexityDiscovery: items.length > 0,
    };
  } catch {
    return { items: [], usedPerplexityDiscovery: false };
  }
}

async function maybeCurateWithPerplexity(items) {
  const apiKey =
    getEnv("PERPLEXITY_API_KEY") ||
    getEnv("PPLX_API_KEY") ||
    DEFAULT_PERPLEXITY_KEY;

  if (!apiKey || !items.length) {
    return { items, usedPerplexity: false };
  }

  const candidates = items.slice(0, 18).map((item, index) => ({
    rank: index + 1,
    url: item.link,
    title: item.title,
    source: item.source,
    category: item.category,
    date: item.date,
    description: item.description,
  }));

  try {
    const response = await fetch("https://api.perplexity.ai/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "sonar-pro",
        temperature: 0.15,
        max_tokens: 1400,
        messages: [
          {
            role: "system",
            content:
              "You are curating an AI and tech news desk for a founder-operator voice. Pick only the strongest stories and explain why they matter now. Return strict JSON.",
          },
          {
            role: "user",
            content: `Pick the 8 strongest stories from this candidate list and rerank them.\n\nReturn a JSON array where each item is:\n{\n  "url": "candidate url",\n  "deskScore": 0-100,\n  "whyNow": "1 sentence, editorial, no fluff",\n  "angle": "2-4 words"\n}\n\nCandidates:\n${JSON.stringify(candidates, null, 2)}`,
          },
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(`Perplexity ${response.status}`);
    }

    const data = await response.json();
    const raw = data?.choices?.[0]?.message?.content || "";
    const match = raw.match(/\[[\s\S]*\]/);
    if (!match) {
      throw new Error("Perplexity returned no JSON array");
    }

    const curated = JSON.parse(match[0]);
    const enriched = [];

    for (const picked of curated) {
      const original = items.find((item) => item.link === picked.url);
      if (!original) {
        continue;
      }

      enriched.push({
        ...original,
        deskScore: Math.max(0, Math.min(100, Number(picked.deskScore) || 0)),
        whyItMatters: String(picked.whyNow || original.whyItMatters).trim(),
        angle: String(picked.angle || original.angle).trim(),
      });
    }

    if (!enriched.length) {
      throw new Error("Perplexity returned unmatched stories");
    }

    const leftovers = items.filter((item) => !enriched.some((picked) => picked.link === item.link));
    return {
      items: [...enriched, ...leftovers],
      usedPerplexity: true,
    };
  } catch {
    return { items, usedPerplexity: false };
  }
}

async function resolveImageForItem(item) {
  const directCandidates = [item.image, ...(item.imageCandidates || [])].filter(Boolean);

  for (const candidate of directCandidates) {
    if (/^https?:\/\//i.test(candidate)) {
      return { imageUrl: candidate, imageKind: "source" };
    }
  }

  try {
    const response = await fetch(item.link, {
      headers: { "user-agent": "ai-feed/2.0 (+vercel)" },
      signal: AbortSignal.timeout(8000),
    });

    if (response.ok) {
      const html = await response.text();
      const ogMatch =
        html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<link[^>]+rel=["']image_src["'][^>]+href=["']([^"']+)["']/i);

      if (ogMatch?.[1]) {
        return { imageUrl: ogMatch[1], imageKind: "metadata" };
      }
    }
  } catch {
    // Ignore metadata extraction failure and use a generated fallback.
  }

  return { imageUrl: fallbackImageFor(item), imageKind: "fallback" };
}

function cleanArticleText(html) {
  return stripHtml(
    String(html || "")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " "),
  );
}

function summarizeArticleText(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) {
    return "";
  }

  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
    .filter((sentence) => sentence.length > 50);

  return sentences.slice(0, 5).join(" ").slice(0, 1200);
}

async function fetchArticleContext(item) {
  try {
    const response = await fetch(item.link, {
      headers: { "user-agent": "ai-feed/2.0 (+vercel)" },
      signal: AbortSignal.timeout(9000),
    });

    if (!response.ok) {
      return "";
    }

    const html = await response.text();
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const descriptionMatch =
      html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);

    const paragraphs = [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
      .map((match) => cleanArticleText(match[1]))
      .filter((paragraph) => paragraph.length > 80)
      .slice(0, 8)
      .join(" ");

    return summarizeArticleText(
      [
        titleMatch?.[1] ? cleanArticleText(titleMatch[1]) : "",
        descriptionMatch?.[1] ? cleanArticleText(descriptionMatch[1]) : "",
        paragraphs,
      ]
        .filter(Boolean)
        .join(" "),
    );
  } catch {
    return "";
  }
}

function trimDraft(value, maxLength = 230) {
  const clean = String(value || "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLength) {
    return clean;
  }

  return `${clean.slice(0, maxLength - 1).trimEnd()}…`;
}

function buildFallbackDraft(item) {
  const lead = item.title.replace(/[.!?]+$/, "");
  const angle = item.angle || "Market signal";
  const body = `${lead}. ${item.whyItMatters} My read: ${angle.toLowerCase()} story, not just a headline.`;
  return trimDraft(body, 220);
}

module.exports = {
  SOURCES,
  fetchSources,
  discoverFreshStoriesWithPerplexity,
  maybeCurateWithPerplexity,
  resolveImageForItem,
  fetchArticleContext,
  trimDraft,
  buildFallbackDraft,
};
