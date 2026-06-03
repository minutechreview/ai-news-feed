const { getEnv } = require("./env");

function getLinkedInVersion() {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${year}${month}`;
}

function hasLinkedInCredentials() {
  return Boolean(getEnv("LINKEDIN_ACCESS_TOKEN") && getEnv("LINKEDIN_PERSON_URN"));
}

function getLinkedInHeaders(extra = {}) {
  return {
    Authorization: `Bearer ${getEnv("LINKEDIN_ACCESS_TOKEN")}`,
    "Content-Type": "application/json",
    "X-Restli-Protocol-Version": "2.0.0",
    "Linkedin-Version": getLinkedInVersion(),
    ...extra,
  };
}

async function uploadLinkedInImage(buffer, mimeType) {
  const accessToken = getEnv("LINKEDIN_ACCESS_TOKEN");
  const personUrn = getEnv("LINKEDIN_PERSON_URN");

  if (!accessToken || !personUrn) {
    throw new Error("LinkedIn credentials are missing");
  }

  const initializeResponse = await fetch("https://api.linkedin.com/rest/images?action=initializeUpload", {
    method: "POST",
    headers: getLinkedInHeaders(),
    body: JSON.stringify({
      initializeUploadRequest: {
        owner: personUrn,
      },
    }),
  });

  if (!initializeResponse.ok) {
    const detail = await initializeResponse.text().catch(() => "");
    console.error("LinkedIn image init error", {
      status: initializeResponse.status,
      detail,
    });
    throw new Error(`LinkedIn image init failed (${initializeResponse.status})${detail ? `: ${detail}` : ""}`);
  }

  const initialized = await initializeResponse.json();
  const uploadUrl = initialized?.value?.uploadUrl;
  const imageUrn = initialized?.value?.image;

  if (!uploadUrl || !imageUrn) {
    throw new Error("LinkedIn image init did not return an upload target");
  }

  const uploadResponse = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": mimeType || "image/png",
    },
    body: buffer,
  });

  if (!uploadResponse.ok) {
    const detail = await uploadResponse.text().catch(() => "");
    console.error("LinkedIn image upload error", {
      status: uploadResponse.status,
      detail,
    });
    throw new Error(`LinkedIn image upload failed (${uploadResponse.status})${detail ? `: ${detail}` : ""}`);
  }

  return imageUrn;
}

async function createLinkedInPost(text, options = {}) {
  const accessToken = getEnv("LINKEDIN_ACCESS_TOKEN");
  const personUrn = getEnv("LINKEDIN_PERSON_URN");

  if (!accessToken || !personUrn) {
    throw new Error("LinkedIn credentials are missing");
  }

  const content = options.imageUrn
    ? {
        media: {
          id: options.imageUrn,
          ...(options.altText ? { altText: String(options.altText).slice(0, 4086) } : {}),
        },
      }
    : undefined;

  const response = await fetch("https://api.linkedin.com/rest/posts", {
    method: "POST",
    headers: getLinkedInHeaders(),
    body: JSON.stringify({
      author: personUrn,
      commentary: String(text || "").trim(),
      visibility: "PUBLIC",
      distribution: {
        feedDistribution: "MAIN_FEED",
        targetEntities: [],
        thirdPartyDistributionChannels: [],
      },
      ...(content ? { content } : {}),
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("LinkedIn publish error", {
      status: response.status,
      detail,
      hasImage: Boolean(options.imageUrn),
    });
    throw new Error(`LinkedIn publish failed (${response.status})${detail ? `: ${detail}` : ""}`);
  }

  const postId = response.headers.get("x-restli-id") || "";
  const entity = postId || "post";

  return {
    id: postId,
    url: `https://www.linkedin.com/feed/update/${entity}/`,
  };
}

module.exports = {
  createLinkedInPost,
  hasLinkedInCredentials,
  uploadLinkedInImage,
};
