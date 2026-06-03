const crypto = require("node:crypto");
const { getEnv } = require("./env");

function percentEncode(value) {
  return encodeURIComponent(String(value))
    .replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function oauthConfig() {
  return {
    consumerKey: getEnv("X_OAUTH_CONSUMER_KEY"),
    consumerSecret: getEnv("X_OAUTH_CONSUMER_SECRET"),
    accessToken: getEnv("X_OAUTH_ACCESS_TOKEN"),
    accessTokenSecret: getEnv("X_OAUTH_ACCESS_TOKEN_SECRET"),
  };
}

function hasXCredentials() {
  const config = oauthConfig();
  return Object.values(config).every(Boolean);
}

function buildOAuthHeader(method, url, extraParams = {}) {
  const { consumerKey, consumerSecret, accessToken, accessTokenSecret } = oauthConfig();

  if (!consumerKey || !consumerSecret || !accessToken || !accessTokenSecret) {
    throw new Error("Missing X OAuth credentials");
  }

  const oauthParams = {
    oauth_consumer_key: consumerKey,
    oauth_nonce: crypto.randomBytes(12).toString("hex"),
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
    oauth_token: accessToken,
    oauth_version: "1.0",
  };

  const parsed = new URL(url);
  const allParams = new URLSearchParams(parsed.search);

  for (const [key, value] of Object.entries(extraParams)) {
    if (value !== undefined && value !== null && value !== "") {
      allParams.append(key, String(value));
    }
  }

  for (const [key, value] of Object.entries(oauthParams)) {
    allParams.append(key, value);
  }

  const signatureBase = [
    method.toUpperCase(),
    percentEncode(`${parsed.origin}${parsed.pathname}`),
    percentEncode(
      [...allParams.entries()]
        .sort(([leftKey, leftValue], [rightKey, rightValue]) => {
          if (leftKey === rightKey) {
            return leftValue.localeCompare(rightValue);
          }

          return leftKey.localeCompare(rightKey);
        })
        .map(([key, value]) => `${percentEncode(key)}=${percentEncode(value)}`)
        .join("&"),
    ),
  ].join("&");

  const signingKey = `${percentEncode(consumerSecret)}&${percentEncode(accessTokenSecret)}`;
  const signature = crypto.createHmac("sha1", signingKey).update(signatureBase).digest("base64");

  oauthParams.oauth_signature = signature;

  return `OAuth ${Object.entries(oauthParams)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${percentEncode(key)}="${percentEncode(value)}"`)
    .join(", ")}`;
}

async function uploadMedia(buffer, mimeType = "image/png") {
  const boundary = `----ai-feed-${crypto.randomBytes(12).toString("hex")}`;
  const header =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="media"; filename="upload"\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`;
  const footer = `\r\n--${boundary}--\r\n`;
  const body = Buffer.concat([Buffer.from(header, "utf8"), buffer, Buffer.from(footer, "utf8")]);
  const url = "https://upload.twitter.com/1.1/media/upload.json";
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: buildOAuthHeader("POST", url),
      "Content-Type": `multipart/form-data; boundary=${boundary}`,
    },
    body,
  });

  const data = await response.json();
  if (!response.ok || !data?.media_id_string) {
    throw new Error(data?.errors?.[0]?.message || "Media upload failed");
  }

  return data.media_id_string;
}

async function createTweet(text, mediaId, replyToTweetId) {
  const url = "https://api.x.com/2/tweets";
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: buildOAuthHeader("POST", url),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      text,
      media: mediaId ? { media_ids: [mediaId] } : undefined,
      reply: replyToTweetId ? { in_reply_to_tweet_id: replyToTweetId } : undefined,
    }),
  });

  const data = await response.json();
  if (!response.ok || !data?.data?.id) {
    throw new Error(data?.detail || data?.title || "Tweet creation failed");
  }

  return data.data;
}

module.exports = {
  hasXCredentials,
  uploadMedia,
  createTweet,
};
