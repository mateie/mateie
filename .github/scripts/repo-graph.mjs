import { mkdirSync, writeFileSync } from "node:fs";

const REPO = process.env.TARGET_REPO;
const USER = process.env.GH_USER;
const TOKEN = process.env.GH_TOKEN;

if (!REPO || !USER || !TOKEN) {
  throw new Error("TARGET_REPO, GH_USER and GH_TOKEN must be set");
}

const WEEKS = 53;
const CELL = 11;
const GAP = 3;
const PAD = 16;
const TOP = 34;
const STEP = CELL + GAP;

const STEP_SEC = 0.08;
const LEN = 6;
const PAUSE = 12;

const THEMES = {
  light: {
    file: "repo-graph.svg",
    snakeFile: "repo-snake.svg",
    snake: "#8250df",
    text: "#57606a",
    levels: ["#ebedf0", "#9be9a8", "#40c463", "#30a14e", "#216e39"],
  },
  dark: {
    file: "repo-graph-dark.svg",
    snakeFile: "repo-snake-dark.svg",
    snake: "#bc8cff",
    text: "#8b949e",
    levels: ["#161b22", "#0e4429", "#006d32", "#26a641", "#39d353"],
  },
};

// Grid runs from the Sunday ~52 weeks ago to today (UTC)
const now = new Date();
const end = new Date(
  Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
);
const start = new Date(end);
start.setUTCDate(start.getUTCDate() - end.getUTCDay() - (WEEKS - 1) * 7);

async function fetchCounts() {
  const counts = {};
  const emails = (process.env.EXTRA_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  for (let page = 1; ; page++) {
    const url =
      `https://api.github.com/repos/${REPO}/commits` +
      `?since=${start.toISOString()}&per_page=100&page=${page}`;
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    if (!res.ok) {
      throw new Error(`GitHub API ${res.status}: ${await res.text()}`);
    }
    const data = await res.json();
    for (const c of data) {
      const mine =
        c.author?.login?.toLowerCase() === USER.toLowerCase() ||
        emails.includes((c.commit.author.email || "").toLowerCase());
      if (!mine) continue;
      const day = c.commit.author.date.slice(0, 10);
      counts[day] = (counts[day] || 0) + 1;
    }
    if (data.length < 100) break;
  }
  return counts;
}

function render(theme, counts, animated) {
  const days = Math.round((end - start) / 86400000) + 1;
  const max = Math.max(1, ...Object.values(counts));
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const width = PAD * 2 + WEEKS * STEP - GAP;
  const height = TOP + 7 * STEP + 26;

  const P = WEEKS * 7; // snake path length
  const steps = P + PAUSE;
  const dur = (steps * STEP_SEC).toFixed(2);
  const empty = theme.levels[0];

  // Snake path: down column 0, up column 1, down column 2, ...
  const path = [];
  for (let p = 0; p < P; p++) {
    const col = Math.floor(p / 7);
    const r = p % 7;
    const row = col % 2 === 0 ? r : 6 - r;
    path.push({ x: PAD + col * STEP, y: TOP + row * STEP });
  }

  let cells = "";
  let months = "";
  let lastMonth = -1;
  let lastLabelCol = -10;

  for (let i = 0; i < days; i++) {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    const col = Math.floor(i / 7);
    const row = i % 7;
    const key = d.toISOString().slice(0, 10);
    const n = counts[key] || 0;
    const level = n === 0 ? 0 : Math.min(4, Math.ceil((4 * n) / max));
    const x = PAD + col * STEP;
    const y = TOP + row * STEP;

    if (row === 0 && d.getUTCMonth() !== lastMonth && col - lastLabelCol >= 3) {
      const name = d.toLocaleString("en-US", {
        month: "short",
        timeZone: "UTC",
      });
      months += `<text x="${x}" y="${TOP - 8}" font-size="10">${name}</text>`;
      lastMonth = d.getUTCMonth();
      lastLabelCol = col;
    }

    // When does the snake's head reach this cell?
    let eat = "";
    if (animated && level > 0) {
      const p = col * 7 + (col % 2 === 0 ? row : 6 - row);
      eat =
        `<animate attributeName="fill" calcMode="discrete" dur="${dur}s" repeatCount="indefinite" ` +
        `keyTimes="0;${((p + 0.5) / steps).toFixed(4)}" values="${theme.levels[level]};${empty}"/>`;
    }

    cells +=
      `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="2" fill="${theme.levels[level]}">` +
      `<title>${n} commit${n === 1 ? "" : "s"} on ${key}</title>${eat}</rect>`;
  }

  let segs = "";
  if (animated) {
    const keyTimes = Array.from({ length: steps }, (_, s) =>
      (s / steps).toFixed(4)
    ).join(";");
    const at = (s, j) => path[Math.min(P - 1, Math.max(0, s - j))];

    for (let j = LEN - 1; j >= 0; j--) {
      const xs = Array.from({ length: steps }, (_, s) => at(s, j).x).join(";");
      const ys = Array.from({ length: steps }, (_, s) => at(s, j).y).join(";");
      const opacity = (1 - (j / LEN) * 0.6).toFixed(2);
      segs +=
        `<rect width="${CELL}" height="${CELL}" rx="3" fill="${theme.snake}" opacity="${opacity}" x="${path[0].x}" y="${path[0].y}">` +
        `<animate attributeName="x" calcMode="discrete" dur="${dur}s" repeatCount="indefinite" keyTimes="${keyTimes}" values="${xs}"/>` +
        `<animate attributeName="y" calcMode="discrete" dur="${dur}s" repeatCount="indefinite" keyTimes="${keyTimes}" values="${ys}"/>` +
        `</rect>`;
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="-apple-system,Segoe UI,Helvetica,Arial,sans-serif" fill="${theme.text}">
<text x="${PAD}" y="14" font-size="12" font-weight="600">${total} commits to ${REPO} in the last year</text>
${months}
${cells}
${segs}
</svg>`;
}

const counts = await fetchCounts();
mkdirSync("assets", { recursive: true });
for (const theme of Object.values(THEMES)) {
  writeFileSync(`assets/${theme.file}`, render(theme, counts, false));
  writeFileSync(`assets/${theme.snakeFile}`, render(theme, counts, true));
}
console.log(
  "Done:",
  Object.values(counts).reduce((a, b) => a + b, 0),
  "commits"
);
