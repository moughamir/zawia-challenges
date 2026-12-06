/*
  Static code for the marketing mock and the sample reports' playback. These are
  deliberately partial attempts, not passing solutions: the reference answers
  live in data.server.ts and never reach the browser.
*/

export const DEMO_CODE: Record<string, string> = {
  'merge-windows': `/**
 * Merge overlapping booking windows.
 * @param {number[][]} windows pairs of [start, end]
 * @returns {number[][]} merged windows, sorted by start
 */
function mergeWindows(windows) {
  const out = [];
  for (const [start, end] of windows) {
    const hit = out.find(([s, e]) => start <= e && s <= end);
    if (hit) {
      hit[0] = Math.min(hit[0], start);
      hit[1] = Math.max(hit[1], end);
    } else {
      out.push([start, end]);
    }
  }
  return out;
}
`,
  'rate-limiter': `/**
 * @param {number[]} timestamps sorted request times in ms
 * @param {number} limit max allowed requests per window
 * @param {number} windowMs window length in ms
 * @returns {boolean[]} whether each request is allowed
 */
function rateLimit(timestamps, limit, windowMs) {
  let used = 0;
  return timestamps.map((t) => {
    // TODO: drop the requests that are older than t - windowMs
    if (used < limit) {
      used++;
      return true;
    }
    return false;
  });
}
`,
  'top-words': `/**
 * @param {string} text
 * @param {number} k
 * @returns {string[]} the k most frequent words
 */
function topWords(text, k) {
  const counts = new Map();
  for (const word of text.toLowerCase().split(' ')) {
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  // TODO: rank by count, then alphabetically
  return [...counts.keys()].slice(0, k);
}
`,
}
