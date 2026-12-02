// The board's styles for one household: the /*@kids*/ and /*@adults*/ blocks in board.css
// are repeated for each person, in place (rule order matters), and colours are defined
// for kids and adults beyond the two the board was designed with.

import template from "./board.css?raw";

const SAFE_ID = /^[a-z][a-z0-9_-]{0,39}$/;

// Kid colours from the third kid on: [colour, soft background, ink, solid card] in light, then dark.
// (The first two are the board's own --k1 and --k2.)
const KID_PALETTE = [
  [["#6B3FA0", "#ECE3F7", "#43246B", "#5E3590"], ["#B08CE0", "#2A1C3D", "#DCCBF5", "#6A3FA3"]], // violet
  [["#9A5B00", "#F8EBD6", "#5E3700", "#8A5200"], ["#E0A64A", "#3A2A10", "#F5DDB0", "#9A5D0A"]], // amber
  [["#3949AB", "#E3E6F8", "#1F2A6E", "#33419A"], ["#8F9BEA", "#1C2246", "#CDD3F8", "#3B4BB0"]], // indigo
  [["#A3247F", "#F8E0F0", "#651350", "#911F71"], ["#E07CC3", "#3A1430", "#F6C6E8", "#A3287F"]], // magenta
  [["#4E6B1F", "#E8F0D8", "#2F4210", "#456019"], ["#A8C96A", "#1F2A10", "#DCEBC0", "#55752A"]], // olive
  [["#8C3B2E", "#F6E2DE", "#55201A", "#7E3428"], ["#E8907F", "#3A1A15", "#F7CFC7", "#94402F"]], // brick
];
// Adult colours from the third adult on: [light, dark]. (The first two are --a1 and --a2.)
const ADULT_PALETTE = [
  ["#862E9C", "#DA77F2"],
  ["#5C6B7A", "#AAB6C3"],
];

/** People sorted by `order`, each with a colour slot (1, 2, … among kids, and among adults). */
export function withSlots(people = []) {
  const sorted = people.filter((p) => SAFE_ID.test(p.id || "")).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  const slotted = (kind) => sorted.filter((p) => p.kind === kind).map((p, i) => ({ ...p, slot: p.slot || i + 1 }));
  return [...slotted("kid"), ...slotted("adult")];
}

export function boardCss(people) {
  const all = withSlots(people);
  const kids = all.filter((p) => p.kind === "kid");
  const adults = all.filter((p) => p.kind === "adult");
  const css = template.replace(/\/\*@(kids|adults)\*\/([\s\S]*?)\/\*@end\*\//g, (_, which, body) =>
    (which === "kids" ? kids : adults).map((p) => body.replaceAll("{K}", p.id).replaceAll("{N}", String(p.slot))).join(" "),
  );
  return palette(kids, adults) + css;
}

/** Puts the household's board styles on the page (once at start, again if the people change). */
export function installBoardCss(people) {
  let el = document.getElementById("board-css");
  if (!el) {
    el = document.createElement("style");
    el.id = "board-css";
    document.head.appendChild(el);
  }
  el.textContent = boardCss(people);
}

function palette(kids, adults) {
  const light = [];
  const dark = [];
  for (const k of kids.filter((k) => k.slot > 2)) {
    const [l, d] = KID_PALETTE[(k.slot - 3) % KID_PALETTE.length];
    const n = k.slot;
    light.push(`--k${n}:${l[0]};--k${n}-soft:${l[1]};--k${n}-ink:${l[2]};--hero-k${n}:${l[3]};--av-k${n}-bg:${l[3]};--av-k${n}-fg:#fff`);
    dark.push(`--k${n}:${d[0]};--k${n}-soft:${d[1]};--k${n}-ink:${d[2]};--hero-k${n}:${d[3]};--av-k${n}-bg:var(--k${n}-soft);--av-k${n}-fg:var(--k${n})`);
  }
  for (const a of adults.filter((a) => a.slot > 2)) {
    const [l, d] = ADULT_PALETTE[(a.slot - 3) % ADULT_PALETTE.length];
    light.push(`--a${a.slot}:${l}`);
    dark.push(`--a${a.slot}:${d}`);
  }
  // lanes in the day and week views; choices per row in the phone's kid filter (Everyone + kids, at most 4)
  const L = [`--lanes:${Math.max(1, kids.length)}`, `--kidseg:${Math.min(kids.length + 1, 4)}`, ...light].join(";");
  if (!dark.length) return `:root{${L}}\n`;
  const D = dark.join(";");
  return (
    `:root{${L}}\n` +
    `@media (prefers-color-scheme:dark){:root:not([data-mode="light"]){${D}}}\n` +
    `:root[data-mode="dark"]{${D}}\n:root[data-mode="light"]{${light.join(";")}}\n`
  );
}
