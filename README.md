# Fastest Top-10 Word Frequency Sprint in Node

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/toirant/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636-repo/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/toirant/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636-repo/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

Entry for the make.fun bounty
[u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636):
find the ten most frequent lowercase ASCII words in a text, least CPU wins.

`main.ts` (plain JavaScript, run as `node main.ts`) reads the single test
file from `/input/<id>.in` and writes the top ten words to
`/output/<id>.out`, one per line as `<word> <count>`, sorted by count
descending and then word ascending in byte order. Fewer than ten distinct
words are all written.

## How it is fast

- The file is read once into a `Buffer` with a sentinel byte appended, so
  the scan loop needs no end-of-buffer check per byte.
- Words are hashed while scanning and counted in a custom open-addressing
  hash table over the raw bytes. No string is allocated for a word
  occurrence; a word is stored as an offset and length into the buffer,
  and only the final ten become strings.
- Table slots are interleaved in one `Int32Array` (hash, offset, length,
  count), so a probe touches one cache line. The table doubles past 75%
  load.
- Words of three letters or fewer are counted in a direct array indexed
  by their letters, skipping the hash table entirely.
- Hash collisions are always resolved by comparing the actual bytes;
  long words use `Buffer.compare` (native memcmp).
- The top ten are selected in a single pass over the distinct words,
  with a first-letter shortcut for tied candidates. Nothing is sorted.

## Local check

```sh
node main.ts input.txt output.txt   # optional path override for testing
node main.ts                        # grader form: /input -> /output
```

Validated against the kit's four public examples (including the 1.37 MB
practice test) and against a naive `Map`-based reference on fuzzed and
edge-case inputs: mixed whitespace, no trailing whitespace, counts past
65,535, 3,000-letter words sharing a 2,999-letter prefix, all-tied
distinct words, and a table-growth case past 98k distinct words.

## License

MIT
