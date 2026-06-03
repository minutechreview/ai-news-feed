const {
  buildFallbackDraft,
  fetchArticleContext,
  resolveImageForItem,
  trimDraft,
} = require("./_lib/news");
const { getEnv } = require("./_lib/env");

// Add your Perplexity API key to .env as PERPLEXITY_API_KEY
const DEFAULT_PERPLEXITY_KEY = "";

function normalizeSentence(value) {
  const clean = String(value || "")
    .replace(/[–—]/g, ", ")
    .replace(/\s-\s/g, ", ")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) {
    return "";
  }

  if (/[.!?]$/.test(clean)) {
    return clean;
  }

  return `${clean}.`;
}

function looksTruncated(value) {
  const clean = String(value || "").trim();
  if (!clean) {
    return true;
  }

  return (
    /(?:\bwhen|\bif|\bbut|\bso|\bbecause|\bwhile|\bthat|\bwhich)\s*$/i.test(clean) ||
    /[—-]\s*$/.test(clean) ||
    /\.\.\.$/.test(clean) ||
    /…$/.test(clean)
  );
}

function finalizeDraft(value, fallback, maxLength = 180) {
  const candidate = normalizeSentence(trimDraft(value, maxLength));
  if (!candidate || looksTruncated(candidate)) {
    return normalizeSentence(trimDraft(fallback, maxLength));
  }

  return candidate;
}

function finalizeLongDraft(value, fallback, maxLength = 1200) {
  const trimToSentence = (input) => {
    const clean = String(input || "").trim();
    if (clean.length <= maxLength) {
      return clean;
    }

    const sliced = clean.slice(0, maxLength);
    const sentenceEnd = Math.max(sliced.lastIndexOf("."), sliced.lastIndexOf("!"), sliced.lastIndexOf("?"));
    if (sentenceEnd > Math.floor(maxLength * 0.55)) {
      return sliced.slice(0, sentenceEnd + 1).trim();
    }

    const paragraphBreak = sliced.lastIndexOf("\n\n");
    if (paragraphBreak > Math.floor(maxLength * 0.45)) {
      return sliced.slice(0, paragraphBreak).trim();
    }

    const space = sliced.lastIndexOf(" ");
    return sliced.slice(0, Math.max(space, 0)).trim();
  };

  const normalizeParagraphs = (input) => String(input || "")
    .replace(/\r/g, "")
    .split(/\n{2,}/)
    .map((part) => part
      .replace(/[–—]/g, ", ")
      .replace(/\s-\s/g, ", ")
      .replace(/[ \t]+/g, " ")
      .trim())
    .filter(Boolean)
    .join("\n\n");

  const candidate = trimToSentence(normalizeParagraphs(value));
  if (!candidate || looksTruncated(candidate)) {
    return trimToSentence(normalizeParagraphs(fallback));
  }

  return candidate;
}

function finalizeThread(items, fallbackLines) {
  const source = Array.isArray(items) ? items : [];
  const cleaned = source
    .map((item) => finalizeDraft(item, "", 240))
    .filter(Boolean)
    .slice(0, 5);

  if (cleaned.length >= 2) {
    return cleaned;
  }

  return fallbackLines.map((line) => finalizeDraft(line, "", 240)).filter(Boolean);
}

async function readBody(req) {
  if (typeof req.body === "object" && req.body) {
    return req.body;
  }

  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const body = await readBody(req);
    const item = body?.item;
    const mode = body?.mode || "market";
    const platform = body?.platform === "linkedin" ? "linkedin" : "x";

    if (!item?.title || !item?.link) {
      res.status(400).json({ error: "Missing story payload" });
      return;
    }

    const image = await resolveImageForItem(item);
    const articleContext = await fetchArticleContext(item);
    const apiKey =
      getEnv("PERPLEXITY_API_KEY") ||
      getEnv("PPLX_API_KEY") ||
      DEFAULT_PERPLEXITY_KEY;

    const fallbackDraft =
      platform === "linkedin"
        ? `${item.title.replace(/[.!?]+$/, "")}. What makes me pay attention here is where this puts the leverage for builders.`
        : `${item.title.replace(/[.!?]+$/, "")}. Bigger signal than headline if you're tracking who actually controls the choke points.`;
    const fallbackAlternate =
      platform === "linkedin"
        ? `${item.title.replace(/[.!?]+$/, "")}. This is interesting because it says more about the market structure than the headline itself.`
        : `${item.title.replace(/[.!?]+$/, "")}. This feels less about the announcement and more about where power is actually sitting.`;
    const fallbackMarket =
      platform === "linkedin"
        ? `${item.title.replace(/[.!?]+$/, "")}. From where I'm sitting, the market keeps rewarding whoever owns distribution, compute, or both.`
        : `${item.title.replace(/[.!?]+$/, "")}. Market's basically saying the model race is turning into a distribution and compute race, and everyone else is paying rent.`;
    const fallbackThread = [
      platform === "linkedin"
        ? `${item.title.replace(/[.!?]+$/, "")}. What makes me pay attention is not just the announcement itself, but what it says about where leverage is building in AI right now.`
        : `${item.title.replace(/[.!?]+$/, "")}. My read is this is less about one company winning and more about where leverage is consolidating.`,
      platform === "linkedin"
        ? `From where I'm sitting, a lot of the market still talks like better models alone decide the winner. It looks more like compute, capital, and distribution are deciding who gets room to keep moving.`
        : `The market keeps acting like better models are the whole game. Feels more like compute, capital, and default distribution are deciding who gets to stay in the race.`,
      platform === "linkedin"
        ? `That matters for builders because your product roadmap can quietly become dependent on somebody else's pricing, access, or defaults. I pay attention to that more than the press release layer.`
        : `That is rough for smaller labs and even rougher for startups building on top of them. If your stack depends on somebody else's pricing or access, your moat is thinner than it looks.`,
      platform === "linkedin"
        ? `Makes me wonder which teams are actually building durable product leverage, and which ones just have temporary momentum while the infrastructure tide is with them.`
        : `This is why every big AI headline now feels like infrastructure news wearing a product costume.`,
    ];

    let draft = finalizeDraft(buildFallbackDraft(item), fallbackDraft);
    let alternate = finalizeDraft(fallbackAlternate, fallbackMarket);
    let thread = finalizeThread([], fallbackThread);
    let note = item.whyItMatters || "Strong enough to post because it changes the product or platform picture.";

    if (platform === "linkedin") {
      draft = finalizeLongDraft(fallbackMarket, fallbackDraft, 900);
      alternate = finalizeLongDraft(fallbackAlternate, fallbackMarket, 900);
      thread = [finalizeLongDraft(fallbackThread.join("\n\n"), fallbackMarket, 1200)];
    }

    if (apiKey) {
      try {
        const response = await fetch("https://api.perplexity.ai/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "sonar-pro",
            temperature: 0.35,
            max_tokens: 900,
            messages: [
              {
                role: "system",
                content:
                  platform === "linkedin"
                    ? "You write LinkedIn posts in a first person casual learner voice. Follow these rules exactly: slightly more composed than X but never stiff, specific and short, plain English, no guru energy, no corporate phrasing, no buzzwords, no emojis, no hashtags by default, no dates unless specifically requested. This should feel like someone building and learning in public. Medium paragraphs are fine. Return strict JSON only."
                    : "You write X posts in a conversational, casual, reactive voice. Follow these rules exactly: plain English, short punchy takes, builder-first, anti-corporate, anti-guru. This should feel like someone who lives on the timeline, not someone writing scheduled brand copy. Never sound like LinkedIn. No hashtags. No emojis. No buzzwords. No preachy explainer tone. Prefer 1-2 sentences max. Every draft must be complete, standalone, and publishable as a screenshot plus caption. Return strict JSON only.",
              },
              {
                role: "user",
                content: `Write two candidate ${platform === "linkedin" ? "LinkedIn posts" : "X posts"} about this story.

Rules:
- Plain English only
- No corporate phrasing like "excited to share"
- No incomplete endings
- No URL
- No emojis
- No dash punctuation at all
- It should sound like a real opinion, not a summary
- Only mention facts clearly present in the story payload
- Do not invent product names, claims, or consequences
- If the facts are uncertain, keep the take narrower and more observational
- ${platform === "linkedin"
    ? "Main draft should be 110 to 220 words. Alternate should be 90 to 170 words. Use 2 or 3 medium paragraphs. Source link should not be included. Thread mode should become a single detailed LinkedIn post, not a thread."
    : "Keep the main draft under 220 characters. Keep the alternate under 260 characters. 1 or 2 sentences max. Must feel reactive and in the moment. No hashtags. No thread style."}

Mode:
- "quick" means tighter and punchier
- "market" means a little longer, more opinionated, and aligned with current AI market sentiment
- "thread" means ${platform === "linkedin" ? "a deeper, more detailed LinkedIn post with more context and a stronger builder takeaway" : "write a 3 to 5 post thread with each post under 240 characters"}

Story:\n${JSON.stringify(
                  {
                    platform,
                    mode,
                    title: item.title,
                    source: item.source,
                    category: item.category,
                    description: item.description,
                    whyItMatters: item.whyItMatters,
                    angle: item.angle,
                    articleContext,
                  },
                  null,
                  2,
                )}\n\nReturn:\n{\n  "draft": "...",\n  "alternate": "...",\n  "thread": ["post 1", "post 2"],\n  "note": "short plain-English angle note"\n}`,
              },
            ],
          }),
        });

        if (response.ok) {
          const data = await response.json();
          const raw = data?.choices?.[0]?.message?.content || "";
          const match = raw.match(/\{[\s\S]*\}/);
          if (match) {
            const parsed = JSON.parse(match[0]);
            const linkedinDetailed = Array.isArray(parsed.thread)
              ? parsed.thread.join("\n\n")
              : String(parsed.thread || parsed.draft || fallbackThread.join("\n\n"));
            draft = platform === "linkedin"
              ? finalizeLongDraft(parsed.draft, mode === "quick" ? fallbackDraft : fallbackMarket, mode === "thread" ? 1200 : 900)
              : finalizeDraft(parsed.draft, mode === "quick" ? fallbackDraft : fallbackMarket, mode === "quick" ? 180 : 240);
            alternate = platform === "linkedin"
              ? finalizeLongDraft(parsed.alternate, fallbackMarket, 900)
              : finalizeDraft(parsed.alternate, fallbackMarket, 260);
            thread = platform === "linkedin"
              ? [finalizeLongDraft(linkedinDetailed, fallbackThread.join("\n\n"), 1200)]
              : finalizeThread(parsed.thread, fallbackThread);
            note = String(parsed.note || note).trim();
          }
        }
      } catch {
        // Fall back to deterministic drafting.
      }
    }

    res.status(200).json({
      draft,
      alternate,
      thread,
      note,
      articleContext,
      imageUrl: image.imageUrl,
      imageKind: image.imageKind,
    });
  } catch (error) {
    res.status(500).json({
      error: "Draft generation failed",
      detail: error instanceof Error ? error.message : String(error),
    });
  }
};
