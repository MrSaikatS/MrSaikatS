#!/usr/bin/env node
// Generates the picture in the "AI in my workflow" section of README.md:
// a GitHub Actions style run graph of how agents take a change from research to ship.
//
// Usage: node scripts/make-workflow.mjs
// Writes assets/workflow-dark.svg and assets/workflow-light.svg.
// The output is deterministic: running it again gives identical files.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Primer colors, the palette GitHub uses on its own Actions pages.
const THEMES = {
  dark: {
    canvas: "#0d1117",
    inset: "#010409",
    border: "#3d444d",
    line: "#656c76",
    text: "#f0f6fc",
    muted: "#9198a1",
    success: "#3fb950",
    pending: "#d29922",
  },
  light: {
    canvas: "#ffffff",
    inset: "#f6f8fa",
    border: "#d1d9e0",
    line: "#afb8c1",
    text: "#1f2328",
    muted: "#59636e",
    success: "#1a7f37",
    pending: "#9a6700",
  },
};

// Columns run left to right; cards in one column run in parallel.
// "stack" draws the card as a pile, for work split across several agents.
const COLUMNS = [
  [{ name: "research", meta: "read only", stack: true }],
  [{ name: "plan", meta: "lead agent" }],
  [{ name: "build", meta: "in parallel", stack: true }],
  [
    { name: "review", meta: "independent" },
    { name: "browser", meta: "screenshots" },
    { name: "test", meta: "behavior" },
  ],
  [{ name: "ship", meta: "I sign off" }],
];
const FILE = "ai-workflow.yml";
const TRIGGER = "on: every change";

// Layout, in SVG units.
const WIDTH = 726; // same width as the contribution graph at the top
const HEAD = 40;
const PAD_X = 16;
const PAD_Y = 22;
const CARD_W = 112;
const CARD_H = 46;
const ROW_GAP = 10;
const MAX_ROWS = Math.max(...COLUMNS.map((column) => column.length));
const GRAPH_H = MAX_ROWS * CARD_H + (MAX_ROWS - 1) * ROW_GAP;
const HEIGHT = HEAD + PAD_Y * 2 + GRAPH_H;
const COL_STEP = (WIDTH - PAD_X * 2 - CARD_W) / (COLUMNS.length - 1);
const FONT_STACK = `-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif`;

// Animation, in seconds. Each column starts when the one before it is done.
// The run loops: it plays, rests on the green result for HOLD seconds,
// then fades back to queued and starts again after PAUSE.
const START = 0.3;
const RUN = 0.5;
const ROW_STAGGER = 0.15;
const SPIN = 0.8;
const FADE = 0.15;
const HOLD = 2;
const PAUSE = 0.6;

const layout = () => {
  let start = START;
  return COLUMNS.map((column, c) => {
    const x = Math.round(PAD_X + c * COL_STEP);
    const height = column.length * CARD_H + (column.length - 1) * ROW_GAP;
    const top = Math.round(HEAD + PAD_Y + (GRAPH_H - height) / 2);
    const cards = column.map((job, r) => ({
      ...job,
      x,
      y: top + r * (CARD_H + ROW_GAP),
      start,
      done: start + RUN + r * ROW_STAGGER,
    }));
    start = Math.max(...cards.map((card) => card.done));
    return cards;
  });
};

// Opacity keyframes for an element that shows during the given [from, to]
// windows of a timeline that lasts `total` seconds, with short fades between.
const keyframes = (name, windows, total) => {
  const at = (t) =>
    Math.max(
      0,
      ...windows.map(([from, to]) => {
        if (t < from) return 0;
        const up = from <= 0 ? 1 : Math.min(1, (t - from) / FADE);
        const down = to >= total ? 1 : Math.max(0, Math.min(1, 1 - (t - to) / FADE));
        return Math.min(up, down);
      }),
    );
  const times = [...new Set([0, total, ...windows.flatMap(([a, b]) => [a, a + FADE, b, b + FADE])])]
    .filter((t) => t >= 0 && t <= total)
    .sort((a, b) => a - b);
  const stops = times.map((t) => `${+((t / total) * 100).toFixed(2)}%{opacity:${+at(t).toFixed(2)}}`);
  return `@keyframes ${name}{${stops.join("")}}`;
};

// `motion: false` draws the finished run with no animation at all.
export const workflowSvg = (theme, { motion = true } = {}) => {
  const t = THEMES[theme];
  const columns = layout();
  const end = +(Math.max(...columns.at(-1).map((card) => card.done)) + 0.1).toFixed(2);
  const reset = +(end + HOLD).toFixed(2);
  const total = +(reset + PAUSE).toFixed(2);
  const again = [[reset, total]];
  const rules = [];

  // Wraps markup in a group that shows only during `windows`. The resting
  // style is the finished run, so renderers without animation support
  // (and reduced motion) see every job passed.
  const timed = (windows, inFinalState, body) => {
    if (!motion) return inFinalState ? `<g>${body}</g>` : "";
    const name = `k${rules.length}`;
    rules.push(keyframes(name, windows, total));
    return `<g${inFinalState ? "" : ` class="off"`} style="animation:${name} ${total}s linear infinite">${body}</g>`;
  };
  const spinner = (cx, cy) =>
    `<circle class="spin" cx="${cx}" cy="${cy}" r="6" fill="none" stroke="${t.pending}" stroke-width="2" stroke-dasharray="26 12" stroke-linecap="round"/>`;
  const check = (cx, cy) =>
    `<circle cx="${cx}" cy="${cy}" r="7" fill="${t.success}"/><path d="M${cx - 3.2} ${cy + 0.1}l2.1 2.1 4.3-4.3" fill="none" stroke="${t.canvas}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;
  const queued = (cx, cy) =>
    `<circle cx="${cx}" cy="${cy}" r="6.25" fill="none" stroke="${t.muted}" stroke-width="1.5"/>`;
  const status = (cx, cy, start, done) => [
    timed([[0, start], ...again], false, queued(cx, cy)),
    timed([[start, done]], false, spinner(cx, cy)),
    timed([[done, reset]], true, check(cx, cy)),
  ];

  const body = [];
  body.push(
    `<clipPath id="panel"><rect x=".5" y=".5" width="${WIDTH - 1}" height="${HEIGHT - 1}" rx="6"/></clipPath>`,
    `<g clip-path="url(#panel)"><rect width="${WIDTH}" height="${HEIGHT}" fill="${t.canvas}"/><rect y="${HEAD}" width="${WIDTH}" height="${HEIGHT - HEAD}" fill="${t.inset}"/></g>`,
    `<path d="M0 ${HEAD + 0.5}H${WIDTH}" stroke="${t.border}"/>`,
    `<rect x=".5" y=".5" width="${WIDTH - 1}" height="${HEIGHT - 1}" rx="6" fill="none" stroke="${t.border}"/>`,
    `<text x="${PAD_X}" y="25"><tspan class="n">${FILE}</tspan><tspan class="m" dx="8">${TRIGGER}</tspan></text>`,
    timed([[0, end], ...again], false, `${spinner(WIDTH - 26, 20)}<text x="${WIDTH - 40}" y="24.5" text-anchor="end" class="n">In progress</text>`),
    timed([[end, reset]], true, `${check(WIDTH - 26, 20)}<text x="${WIDTH - 40}" y="24.5" text-anchor="end" class="n">Success</text>`),
  );

  // Connectors between every card of one column and every card of the next.
  const dots = [];
  columns.slice(0, -1).forEach((column, c) => {
    for (const a of column) {
      for (const b of columns[c + 1]) {
        const x1 = a.x + CARD_W;
        const y1 = a.y + CARD_H / 2;
        const x2 = b.x;
        const y2 = b.y + CARD_H / 2;
        const mid = (x1 + x2) / 2;
        body.push(`<path d="M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}" fill="none" stroke="${t.line}" stroke-width="1.5"/>`);
        dots.push(`${x1},${y1}`, `${x2},${y2}`);
      }
    }
  });

  for (const column of columns) {
    for (const card of column) {
      const { x, y } = card;
      if (card.stack) {
        body.push(
          `<rect x="${x + 8.5}" y="${y + 10.5}" width="${CARD_W - 17}" height="${CARD_H - 1}" rx="6" fill="${t.canvas}" stroke="${t.border}"/>`,
          `<rect x="${x + 4.5}" y="${y + 5.5}" width="${CARD_W - 9}" height="${CARD_H - 1}" rx="6" fill="${t.canvas}" stroke="${t.border}"/>`,
        );
      }
      body.push(
        `<rect x="${x + 0.5}" y="${y + 0.5}" width="${CARD_W - 1}" height="${CARD_H - 1}" rx="6" fill="${t.canvas}" stroke="${t.border}"/>`,
        ...status(x + 17, y + CARD_H / 2, card.start, card.done),
        `<text x="${x + 32}" y="${y + 20}" class="n">${card.name}</text>`,
        `<text x="${x + 32}" y="${y + 35}" class="m">${card.meta}</text>`,
      );
    }
  }

  for (const dot of new Set(dots)) {
    const [cx, cy] = dot.split(",");
    body.push(`<circle cx="${cx}" cy="${cy}" r="3" fill="${t.canvas}" stroke="${t.line}" stroke-width="1.5"/>`);
  }

  const style = [
    `text{font-family:${FONT_STACK}}`,
    `.n{font-size:12px;font-weight:600;fill:${t.text}}`,
    `.m{font-size:11px;fill:${t.muted}}`,
    ...(motion
      ? [
          `.off{opacity:0}`,
          `.spin{transform-box:fill-box;transform-origin:center;animation:spin ${SPIN}s linear infinite}`,
          `@keyframes spin{to{transform:rotate(360deg)}}`,
          ...rules,
          `@media (prefers-reduced-motion:reduce){g,circle{animation:none!important}}`,
        ]
      : []),
  ];

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-labelledby="title">`,
    `<title id="title">AI workflow: research agents, a lead agent that plans, build agents, then review, browser and behavior checks before I ship</title>`,
    `<style>`,
    ...style,
    `</style>`,
    ...body,
    `</svg>`,
  ].join("\n") + "\n";
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const assets = join(root, "assets");
  mkdirSync(assets, { recursive: true });
  for (const theme of Object.keys(THEMES)) {
    const file = join(assets, `workflow-${theme}.svg`);
    writeFileSync(file, workflowSvg(theme));
    console.log(`wrote ${file}`);
  }
}
