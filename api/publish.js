const { createTweet, hasXCredentials, uploadMedia } = require("./_lib/x");
const { createLinkedInPost, hasLinkedInCredentials, uploadLinkedInImage } = require("./_lib/linkedin");
const { resolveImageForItem, trimDraft } = require("./_lib/news");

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

function trimForPosting(draft, link, includeLink = false) {
  const cleanDraft = trimDraft(draft, includeLink ? 240 : 278);

  if (!includeLink) {
    return cleanDraft;
  }

  const withLink = cleanDraft.includes(link) ? cleanDraft : `${cleanDraft} ${link}`.trim();

  if (withLink.length <= 280) {
    return withLink;
  }

  const allowance = Math.max(180, 279 - link.length - 1);
  return `${trimDraft(cleanDraft, allowance)} ${link}`.trim();
}

function parseThreadDraft(thread, draft) {
  if (Array.isArray(thread) && thread.length) {
    return thread.map((item) => String(item || "").trim()).filter(Boolean);
  }

  return String(draft || "")
    .split(/\n\s*\n/)
    .map((item) => item.replace(/^\d+\.\s*/, "").trim())
    .filter(Boolean);
}

async function downloadImage(url) {
  if (String(url || "").startsWith("data:")) {
    const match = String(url).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) {
      throw new Error("Unsupported inline image format");
    }

    return {
      buffer: Buffer.from(match[2], "base64"),
      mimeType: match[1],
    };
  }

  const response = await fetch(url, {
    headers: { "user-agent": "ai-feed/2.0 (+vercel)" },
    signal: AbortSignal.timeout(12000),
  });

  if (!response.ok) {
    throw new Error(`Image fetch failed (${response.status})`);
  }

  const arrayBuffer = await response.arrayBuffer();
  const mimeType = response.headers.get("content-type") || "image/png";
  return {
    buffer: Buffer.from(arrayBuffer),
    mimeType,
  };
}

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const body = await readBody(req);
    const item = body?.item;
    const draft = body?.draft;
    const platform = body?.platform === "linkedin" ? "linkedin" : "x";
    const includeLink = body?.includeLink === true;
    const mode = body?.mode || "market";
    const threadDraft = parseThreadDraft(body?.thread, draft);

    if (!item?.title || !item?.link || !draft) {
      res.status(400).json({ error: "Missing publish payload" });
      return;
    }

    if (platform === "linkedin" && !hasLinkedInCredentials()) {
      res.status(503).json({
        error: "Posting is not configured",
        detail: "Add LinkedIn OAuth credentials to the runtime environment before publishing.",
      });
      return;
    }

    if (platform === "x" && !hasXCredentials()) {
      res.status(503).json({
        error: "Posting is not configured",
        detail: "Add X OAuth credentials to the runtime environment before publishing.",
      });
      return;
    }

    if (platform === "linkedin") {
      const text = trimDraft(String(draft || "").trim(), 3000);
      let imageUrl = body?.imageUrl;
      if (!imageUrl) {
        imageUrl = (await resolveImageForItem(item)).imageUrl;
      }

      let imageUrn = null;

      try {
        const image = await downloadImage(imageUrl);
        const mimeType = /^image\/(png|jpeg|jpg|gif|webp)$/i.test(image.mimeType)
          ? image.mimeType
          : "image/png";
        imageUrn = await uploadLinkedInImage(
          image.buffer,
          mimeType === "image/jpg" ? "image/jpeg" : mimeType,
        );
      } catch {
        const fallback = await resolveImageForItem({ ...item, image: null, imageCandidates: [] });
        imageUrl = fallback.imageUrl;
        const image = await downloadImage(imageUrl);
        imageUrn = await uploadLinkedInImage(image.buffer, "image/png");
      }

      const post = await createLinkedInPost(text, {
        imageUrn,
        altText: item.title || item.whyItMatters || "LinkedIn post image",
      });

      res.status(200).json({
        ok: true,
        platform,
        postId: post.id,
        postUrl: post.url,
        imageUrl,
        imageUrn,
        text,
      });
      return;
    }

    let imageUrl = body?.imageUrl;
    if (!imageUrl) {
      imageUrl = (await resolveImageForItem(item)).imageUrl;
    }

    let mediaId = null;

    try {
      const image = await downloadImage(imageUrl);
      const mimeType = /^image\/(png|jpeg|jpg|gif|webp)$/i.test(image.mimeType)
        ? image.mimeType
        : "image/png";
      mediaId = await uploadMedia(image.buffer, mimeType === "image/jpg" ? "image/jpeg" : mimeType);
    } catch {
      const fallback = await resolveImageForItem({ ...item, image: null, imageCandidates: [] });
      const image = await downloadImage(fallback.imageUrl);
      mediaId = await uploadMedia(image.buffer, "image/png");
      imageUrl = fallback.imageUrl;
    }

    let tweet;
    let tweetUrl;

    if (mode === "thread" && threadDraft.length > 1) {
      let previousId = null;
      const posted = [];
      for (const post of threadDraft) {
        const text = trimForPosting(post, item.link, false);
        const current = await createTweet(text, previousId ? null : mediaId, previousId);
        previousId = current.id;
        posted.push(current);
      }
      tweet = posted[0];
      tweetUrl = `https://x.com/i/web/status/${tweet.id}`;
    } else {
      const text = trimForPosting(draft, item.link, includeLink);
      tweet = await createTweet(text, mediaId);
      tweetUrl = `https://x.com/i/web/status/${tweet.id}`;
    }

    res.status(200).json({
      ok: true,
      tweetId: tweet.id,
      tweetUrl,
      imageUrl,
      text: mode === "thread" && threadDraft.length > 1 ? threadDraft.join("\n\n") : trimForPosting(draft, item.link, includeLink),
    });
  } catch (error) {
    console.error("Publish route failed", {
      platform: req?.body?.platform || "unknown",
      message: error instanceof Error ? error.message : String(error),
    });
    res.status(500).json({
      error: "Publish failed",
      detail: error instanceof Error ? error.message : String(error),
    });
  }
};
