// Sizing for the couple's names on the opening screen. Names vary from "Wei" to
// "Muhammad Farhan", so the type shrinks to fit the longest line instead of
// breaking inside a name. CJK characters are about twice as wide as Latin ones.
const WIDE = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/u;

export function lineUnits(text) {
  return [...String(text ?? "")].reduce((n, ch) => n + (WIDE.test(ch) ? 2 : 1), 0);
}

export function longestLine(lines) {
  return Math.max(1, ...lines.map(lineUnits));
}

// Minimal sets one word to a line; the ampersand stays with the word after it.
export function nameWords(first, second) {
  const words = (s) => String(s ?? "").split(/\s+/).filter(Boolean);
  const [head = "", ...rest] = words(second);
  return [...words(first), `& ${head}`, ...rest];
}
