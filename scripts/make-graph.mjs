#!/usr/bin/env node
// Generates the contribution-graph header shown at the top of README.md:
// a GitHub-style contribution graph whose squares spell WORD.
//
// Usage: node scripts/make-graph.mjs
// Writes assets/graph-dark.svg and assets/graph-light.svg.
// The output is deterministic: running it again gives identical files.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const WORD = "SAIKAT";
const WEEKS = 53;
const SEED = 11; // change to reshuffle the background squares

// GitHub's own contribution-graph colors, from empty (0) to busiest (4).
const THEMES = {
  dark: {
    text: "#9198a1",
    border: "rgba(255,255,255,0.05)",
    levels: ["#151b23", "#033a16", "#196c2e", "#2ea043", "#56d364"],
  },
  light: {
    text: "#59636e",
    border: "rgba(31,35,40,0.06)",
    levels: ["#eff2f5", "#aceebb", "#4ac26b", "#2da44e", "#116329"],
  },
};

// 5×7 pixel letters. Add more here to spell other words.
const FONT = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
};

// Layout, in SVG units. A week is one column of 7 days.
const DAYS = 7;
const CELL = 10;
const STEP = 13; // cell + gap
const LEFT = 34; // room for the Mon/Wed/Fri labels
const TOP = 22; // room for the month labels
const WIDTH = LEFT + WEEKS * STEP + 3;
const HEIGHT = 140;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FONT_STACK = `-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif`;

// Animation: columns fade in left to right, once.
const FIRST_DELAY = 0.1; // seconds
const COLUMN_DELAY = 0.03; // seconds between columns

/** Level (0–4) for every cell, as levels[week][day]. Shared by both themes. */
function buildLevels() {
  for (const ch of WORD) {
    if (!FONT[ch]) throw new Error(`No glyph for "${ch}" in FONT`);
  }
  const wordWidth = WORD.length * 6 - 1; // 5 columns per letter + 1 gap
  if (wordWidth + 2 > WEEKS) throw new Error(`"${WORD}" is too wide for ${WEEKS} weeks`);

  const start = Math.floor((WEEKS - wordWidth) / 2);
  const end = start + wordWidth; // exclusive
  const lit = new Set();
  [...WORD].forEach((ch, i) =>
    FONT[ch].forEach((row, day) =>
      [...row].forEach((bit, x) => {
        if (bit === "1") lit.add(`${start + i * 6 + x},${day}`);
      }),
    ),
  );

  // Park–Miller generator, so the "random" background never changes.
  let state = SEED;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;

  const levels = [];
  for (let week = 0; week < WEEKS; week++) {
    const column = [];
    for (let day = 0; day < DAYS; day++) {
      const r = random();
      if (lit.has(`${week},${day}`)) {
        column.push(4);
      } else if (week >= start - 1 && week <= end) {
        column.push(0); // keep the letters and a one-week margin clean
      } else {
        // Scattered activity that gets denser away from the letters.
        const distance = Math.min(Math.abs(week - (start - 1)), Math.abs(week - end));
        const density = Math.min(1, distance / 6);
        column.push(r < 0.55 + 0.3 * (1 - density) ? 0 : r < 0.93 ? 1 : 2);
      }
    }
    levels.push(column);
  }
  return levels;
}

function svg(theme, levels) {
  const { text, border, levels: colors } = THEMES[theme];
  const out = [];

  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-labelledby="title">`,
    `<title id="title">Contribution graph spelling ${WORD}</title>`,
    `<style>`,
    `text{font:11px ${FONT_STACK};fill:${text}}`,
    `rect{stroke:${border};stroke-width:1}`,
    // "both" keeps each column hidden until its turn. Without animation
    // support the squares simply show, since their resting opacity is 1.
    `.w{animation:in .25s ease-out both}`,
    `@keyframes in{from{opacity:0}}`,
    `@media (prefers-reduced-motion:reduce){.w{animation:none}}`,
    `</style>`,
  );

  MONTHS.forEach((month, i) => {
    out.push(`<text x="${LEFT + Math.round((i * WEEKS) / 12) * STEP}" y="13">${month}</text>`);
  });
  [["Mon", 1], ["Wed", 3], ["Fri", 5]].forEach(([label, day]) => {
    out.push(`<text x="0" y="${TOP + day * STEP + 9}">${label}</text>`);
  });

  levels.forEach((column, week) => {
    const delay = (FIRST_DELAY + week * COLUMN_DELAY).toFixed(2);
    const x = LEFT + week * STEP;
    const cells = column
      .map((level, day) => `<rect x="${x}" y="${TOP + day * STEP}" width="${CELL}" height="${CELL}" rx="2" fill="${colors[level]}"/>`)
      .join("");
    out.push(`<g class="w" style="animation-delay:${delay}s">${cells}</g>`);
  });

  // "Less ■■■■■ More" legend, right-aligned under the grid.
  const legendX = WIDTH - 98;
  out.push(`<text x="${legendX - 6}" y="131" text-anchor="end">Less</text>`);
  colors.forEach((color, i) => {
    out.push(`<rect x="${legendX + i * STEP}" y="122" width="${CELL}" height="${CELL}" rx="2" fill="${color}"/>`);
  });
  out.push(`<text x="${legendX + 5 * STEP + 3}" y="131">More</text>`);

  out.push(`</svg>`);
  return out.join("\n") + "\n";
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const assets = join(root, "assets");
mkdirSync(assets, { recursive: true });

const levels = buildLevels();
for (const theme of Object.keys(THEMES)) {
  const file = join(assets, `graph-${theme}.svg`);
  writeFileSync(file, svg(theme, levels));
  console.log(`wrote ${file}`);
}
