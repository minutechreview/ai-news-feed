const fs = require("node:fs");
const path = require("node:path");

let localEnvCache;

function parseDotEnv(content) {
  const parsed = {};

  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const match = trimmed.match(/^([A-Z0-9_]+)=(.*)$/i);
    if (!match) {
      continue;
    }

    let value = match[2] ?? "";
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    parsed[match[1]] = value;
  }

  return parsed;
}

function loadLocalEnv() {
  if (localEnvCache) {
    return localEnvCache;
  }

  const candidates = [
    path.join(process.cwd(), ".env.local"),
    path.join(process.cwd(), ".env"),
  ];

  localEnvCache = {};

  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) {
        continue;
      }

      Object.assign(localEnvCache, parseDotEnv(fs.readFileSync(candidate, "utf8")));
    } catch {
      // Ignore local env load failures. Production should rely on real env vars.
    }
  }

  return localEnvCache;
}

function getEnv(name, fallback = "") {
  return process.env[name] || loadLocalEnv()[name] || fallback;
}

function hasEnv(name) {
  return Boolean(getEnv(name));
}

module.exports = {
  getEnv,
  hasEnv,
};
