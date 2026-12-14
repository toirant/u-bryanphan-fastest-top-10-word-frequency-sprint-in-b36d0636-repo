// Fastest Top-10 Word Frequency Sprint
//
// Reads the single test file from /input/<id>.in (lowercase ASCII words
// separated by whitespace) and writes the ten most frequent words to
// /output/<id>.out as "<word> <count>", count descending, then word
// ascending in byte order. With fewer than ten distinct words, all of
// them are written.
//
// Speed notes:
// - The file is read once into a Buffer with a sentinel byte appended,
//   so the scan loop needs no end-of-buffer check per byte.
// - Words are hashed while scanning (shift/xor, one dependency chain)
//   and counted in a custom open-addressing table over the raw bytes.
//   No string is allocated for a word occurrence; a word is stored as
//   (offset, length) into the buffer and only the final ten are ever
//   turned into strings.
// - Table slots are interleaved in one Int32Array (hash, offset,
//   length, count) so a probe touches one cache line.
// - Words of three letters or fewer are counted in a direct array
//   indexed by their letters, skipping the hash table entirely.
// - Hash collisions are always resolved by comparing the actual
//   bytes; long words use Buffer.compare (native memcmp) instead of
//   a JavaScript loop.
// - The top ten are selected in one pass over the distinct words,
//   never sorting all of them.
//
// Optional argv[2]/argv[3] override the input/output paths for local
// testing; the grader runs plain `node main.ts`.

import {
  closeSync,
  fstatSync,
  openSync,
  readdirSync,
  readSync,
  writeFileSync,
} from 'node:fs';

let inPath = process.argv[2];
let outPath = process.argv[3];
if (!inPath) {
  const name = readdirSync('/input').find((entry) => entry.endsWith('.in'));
  inPath = '/input/' + name;
  outPath = '/output/' + name.slice(0, -3) + '.out';
}

// Read the whole file, with one sentinel zero byte after the text so
// the word scan below always stops on a non-letter.
const fd = openSync(inPath, 'r');
const size = fstatSync(fd).size;
const buf = Buffer.allocUnsafe(size + 1);
let filled = 0;
while (filled < size) {
  filled += readSync(fd, buf, filled, size - filled, filled);
}
closeSync(fd);
buf[size] = 0;

// Hash table sized from the input, capped so the common case stays
// cache-friendly; it doubles if distinct words fill it past 75%.
let cap = 1024;
while (cap < 131072 && cap < size >> 3) cap <<= 1;
let mask = cap - 1;
let tab = new Int32Array(cap * 4); // per slot: hash, offset, length, count
let slots = new Int32Array(cap); // occupied slot indices, in insert order
let distinct = 0;

function grow() {
  const oldTab = tab;
  const oldSlots = slots;
  cap <<= 1;
  mask = cap - 1;
  tab = new Int32Array(cap * 4);
  slots = new Int32Array(cap);
  for (let d = 0; d < distinct; d++) {
    const oldAt = oldSlots[d] * 4;
    let idx = oldTab[oldAt] & mask;
    while (tab[idx * 4] !== 0) idx = (idx + 1) & mask;
    const at = idx * 4;
    tab[at] = oldTab[oldAt];
    tab[at + 1] = oldTab[oldAt + 1];
    tab[at + 2] = oldTab[oldAt + 2];
    tab[at + 3] = oldTab[oldAt + 3];
    slots[d] = idx;
  }
}

// Direct counters for words of 1-3 letters: 26 + 26^2 + 26^3 codes.
// shortAt remembers the first offset of each such word so it can be
// merged into the table (for ranking) after the scan.
const shortCount = new Int32Array(18278);
const shortAt = new Int32Array(18278);

let i = 0;
while (i < size) {
  let c = buf[i];
  if (c < 97 || c > 122) {
    i++;
    continue;
  }
  const start = i;
  let h = 0;
  do {
    h = ((h << 5) ^ c) | 0;
    c = buf[++i];
  } while (c >= 97 && c <= 122);
  const len = i - start;

  if (len <= 3) {
    let code;
    if (len === 1) code = buf[start] - 97;
    else if (len === 2) code = 26 + (buf[start] - 97) * 26 + buf[start + 1] - 97;
    else code = 702 + ((buf[start] - 97) * 26 + buf[start + 1] - 97) * 26 + buf[start + 2] - 97;
    if (shortCount[code] === 0) shortAt[code] = start;
    shortCount[code]++;
    continue;
  }

  // Mix the length in and spread the low bits, which pick the slot.
  h = Math.imul(h ^ len, 0x9e3779b1);
  h ^= h >>> 13;
  if (h === 0) h = 1; // zero marks an empty slot

  let idx = h & mask;
  for (;;) {
    const at = idx * 4;
    const seen = tab[at];
    if (seen === 0) {
      tab[at] = h;
      tab[at + 1] = start;
      tab[at + 2] = len;
      tab[at + 3] = 1;
      slots[distinct++] = idx;
      if (distinct > cap * 0.75) grow();
      break;
    }
    if (seen === h && tab[at + 2] === len) {
      const other = tab[at + 1];
      let equal;
      if (len > 16) {
        equal = buf.compare(buf, start, start + len, other, other + len) === 0;
      } else {
        equal = true;
        for (let k = 0; k < len; k++) {
          if (buf[other + k] !== buf[start + k]) {
            equal = false;
            break;
          }
        }
      }
      if (equal) {
        tab[at + 3]++;
        break;
      }
    }
    idx = (idx + 1) & mask;
  }
}

// Merge the short words into the table so ranking sees every word.
// Each short word is inserted once, so no byte comparison is needed;
// its code, mixed, is a fine slot hash.
for (let code = 0; code < 18278; code++) {
  const count = shortCount[code];
  if (count === 0) continue;
  const len = code < 26 ? 1 : code < 702 ? 2 : 3;
  let h = Math.imul(code + 1, 0x9e3779b1);
  h ^= h >>> 13;
  if (h === 0) h = 1;
  let idx = h & mask;
  while (tab[idx * 4] !== 0) idx = (idx + 1) & mask;
  const at = idx * 4;
  tab[at] = h;
  tab[at + 1] = shortAt[code];
  tab[at + 2] = len;
  tab[at + 3] = count;
  slots[distinct++] = idx;
  if (distinct > cap * 0.75) grow();
}

// Byte-order comparison of two table words; a word that is a prefix
// of another comes first.
function compareWords(a, b) {
  const atA = a * 4;
  const atB = b * 4;
  const lenA = tab[atA + 2];
  const lenB = tab[atB + 2];
  const startA = tab[atA + 1];
  const startB = tab[atB + 1];
  const shared = lenA < lenB ? lenA : lenB;
  for (let k = 0; k < shared; k++) {
    const diff = buf[startA + k] - buf[startB + k];
    if (diff !== 0) return diff;
  }
  return lenA - lenB;
}

// One pass keeping the best ten, best first. A candidate must beat
// the current tenth on count, or tie it and come earlier in byte
// order, so ties at tenth place keep the earliest words.
const top = [];
for (let d = 0; d < distinct; d++) {
  const idx = slots[d];
  const count = tab[idx * 4 + 3];
  if (top.length === 10) {
    const last = top[9];
    const lastCount = tab[last * 4 + 3];
    if (count < lastCount) continue;
    if (count === lastCount) {
      // Most tied candidates lose on their first letter alone; only
      // pay for a full comparison when that letter matches.
      const first = buf[tab[idx * 4 + 1]];
      const lastFirst = buf[tab[last * 4 + 1]];
      if (first > lastFirst) continue;
      if (first === lastFirst && compareWords(idx, last) > 0) continue;
    }
  }
  let place = top.length;
  while (place > 0) {
    const before = top[place - 1];
    const beforeCount = tab[before * 4 + 3];
    if (beforeCount > count) break;
    if (beforeCount === count && compareWords(idx, before) > 0) break;
    place--;
  }
  top.splice(place, 0, idx);
  if (top.length > 10) top.length = 10;
}

let answer = '';
for (const idx of top) {
  const at = idx * 4;
  answer += buf.toString('latin1', tab[at + 1], tab[at + 1] + tab[at + 2]);
  answer += ' ' + tab[at + 3] + '\n';
}
writeFileSync(outPath, answer);
