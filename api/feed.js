const {
  fetchSources,
  discoverFreshStoriesWithPerplexity,
  maybeCurateWithPerplexity,
  resolveImageForItem,
} = require("./_lib/news");
const { hasLinkedInCredentials } = require("./_lib/linkedin");
const { hasXCredentials } = require("./_lib/x");

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const rssItems = await fetchSources();
    const discovered = await discoverFreshStoriesWithPerplexity(rssItems);
    const seen = new Set();
    const items = [...discovered.items, ...rssItems].filter((item) => {
      if (!item?.link || seen.has(item.link)) {
        return false;
      }
      seen.add(item.link);
      return true;
    });
    const curated = await maybeCurateWithPerplexity(items);
    const ordered = curated.items.slice(0, 24);
    const featured = [];

    for (const item of ordered.slice(0, 6)) {
      const image = await resolveImageForItem(item);
      featured.push({
        ...item,
        deskScore: item.deskScore ?? Math.round(item.score * 42),
        imageUrl: image.imageUrl,
        imageKind: image.imageKind,
      });
    }

    const stories = await Promise.all(
      ordered.slice(0, 18).map(async (item) => {
        const image = await resolveImageForItem(item);
        return {
          ...item,
          deskScore: item.deskScore ?? Math.round(item.score * 42),
          imageUrl: image.imageUrl,
          imageKind: image.imageKind,
        };
      }),
    );

    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=60");
    res.status(200).json({
      updatedAt: new Date().toISOString(),
      sourceCount: items.length ? new Set(items.map((item) => item.sourceId)).size : 0,
      storyCount: stories.length,
      usedPerplexity: curated.usedPerplexity,
      usedPerplexityDiscovery: discovered.usedPerplexityDiscovery,
      canPost: hasXCredentials() || hasLinkedInCredentials(),
      canPostByPlatform: {
        x: hasXCredentials(),
        linkedin: hasLinkedInCredentials(),
      },
      featured,
      stories,
    });
  } catch (error) {
    res.status(500).json({
      error: "Failed to build feed",
      detail: error instanceof Error ? error.message : String(error),
    });
  }
};
