require("dotenv").config();

const express = require("express");
const cron = require("node-cron");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const TIME_ZONE = "Asia/Ho_Chi_Minh";

const API_URL =
  "https://eventista-platform-api.1vote.vn/v2/tenants/nlm2rm/events/EVENT_WigVk/candidates";

const PUBLIC_DIR = path.join(__dirname, "public");
const HISTORY_FILE = path.join(__dirname, "history.json");

app.use(express.static(PUBLIC_DIR, {
  etag: true,
  maxAge: "5m"
}));

let history = [];
let lastError = null;
let isUpdating = false;

function readHistory() {
  try {
    if (fs.existsSync(HISTORY_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(HISTORY_FILE, "utf8"));
      history = Array.isArray(parsed) ? parsed : [];
    }
  } catch (error) {
    console.error("Could not read history.json:", error.message);
    history = [];
  }
}

function saveHistory() {
  const tempFile = HISTORY_FILE + ".tmp";
  fs.writeFileSync(tempFile, JSON.stringify(history, null, 2), "utf8");
  fs.renameSync(tempFile, HISTORY_FILE);
}

function hourKey(date) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23"
  }).format(date);
}

async function fetchCandidates() {
  const token = process.env.VOTE_API_TOKEN;

  if (!token || token === "PASTE_FRESH_TOKEN_HERE") {
    throw new Error("Missing VOTE_API_TOKEN. Configure it in .env.");
  }

  const response = await fetch(API_URL, {
    method: "GET",
    headers: {
      "Accept": "application/json",
      "Authorization": `Bearer ${token}`
    },
    signal: AbortSignal.timeout(20000)
  });

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error(`Vote API authorization failed (${response.status}). Refresh the token in .env.`);
    }
    throw new Error(`Vote API returned HTTP ${response.status}.`);
  }

  const payload = await response.json();

  if (payload.errorCode !== 0 || !Array.isArray(payload.data)) {
    throw new Error("Unexpected Vote API response structure.");
  }

  const event = payload.data.find(item =>
    item && item.eventId === "EVENT_WigVk"
  );

  if (!event || !Array.isArray(event.candidates)) {
    throw new Error("Candidates list not found in API response.");
  }

  const candidates = event.candidates
    .map(item => ({
      id: String(item.id ?? ""),
      name: String(item.name ?? "Unknown artist"),
      avatar: typeof item.avatar === "string" ? item.avatar : "",
      votes: Number(item.points)
    }))
    .filter(item =>
      item.id &&
      Number.isFinite(item.votes) &&
      item.votes >= 0
    );

  if (!candidates.length) {
    throw new Error("API returned an empty or invalid candidates list.");
  }

  return candidates.sort((a, b) => b.votes - a.votes);
}

async function updateTracker() {
  if (isUpdating) return { skipped: true };
  isUpdating = true;

  try {
    const candidates = await fetchCandidates();
    const now = new Date();
    const key = hourKey(now);

    const previous = history.length
      ? history[history.length - 1]
      : null;

    const previousById = new Map(
      (previous?.candidates || []).map(item => [item.id, item.votes])
    );

    const record = {
      hourKey: key,
      timestamp: now.toISOString(),
      candidates: candidates.map((candidate, index) => ({
        ...candidate,
        rank: index + 1,
        growthSincePreviousSnapshot: previousById.has(candidate.id)
          ? candidate.votes - previousById.get(candidate.id)
          : null
      }))
    };

    // One record per Vietnam local hour. A manual startup refresh
    // in the same hour replaces that hour's snapshot rather than duplicating it.
    const existingIndex = history.findIndex(item => item.hourKey === key);

    if (existingIndex >= 0) {
      history[existingIndex] = record;
    } else {
      history.push(record);
    }

    history.sort((a, b) =>
      new Date(a.timestamp) - new Date(b.timestamp)
    );

    saveHistory();
    lastError = null;

    console.log(
      `[${key}] Saved ${candidates.length} candidates. Leader: ${candidates[0].name} (${candidates[0].votes})`
    );

    return record;
  } catch (error) {
    lastError = error.message;
    console.error("Tracker update failed:", error.message);
    throw error;
  } finally {
    isUpdating = false;
  }
}

readHistory();

// First snapshot on startup. Scheduled snapshots run at minute 00.
updateTracker().catch(() => {});

cron.schedule("0 * * * *", () => {
  updateTracker().catch(() => {});
}, {
  timezone: TIME_ZONE
});

app.get("/api/top5", (req, res) => {
  const latest = history.length ? history[history.length - 1] : null;
  const now = Date.now();
  const since = now - 24 * 60 * 60 * 1000;

  const recentHistory = history.filter(item =>
    new Date(item.timestamp).getTime() >= since
  );

  const top5 = latest
    ? latest.candidates.slice(0, 5)
    : [];

  res.set("Cache-Control", "no-store");
  res.json({
    timezone: TIME_ZONE,
    latestTimestamp: latest?.timestamp || null,
    latestTop5: top5,
    history24h: recentHistory.map(item => ({
      timestamp: item.timestamp,
      candidates: item.candidates
    })),
    totalSnapshots: history.length,
    lastError
  });
});

app.get("/api/health", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({
    ok: true,
    updating: isUpdating,
    latestTimestamp: history.at(-1)?.timestamp || null,
    lastError
  });
});

app.listen(PORT, () => {
  console.log(`LSX 2026 TOP 5 MEN Tracker running at http://localhost:${PORT}`);
});
