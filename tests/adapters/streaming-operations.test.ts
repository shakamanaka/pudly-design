import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createOperationStream } from '../../src/adapters/providers/streaming-operations';

const fixture = (name: string) => readFileSync(join(process.cwd(), 'tests/adapters/fixtures', name), 'utf8');

function feed(chunks: string[]) {
  const stream = createOperationStream();
  const out: unknown[] = [];
  for (const chunk of chunks) out.push(...stream.push(chunk));
  return { stream, out };
}
function bySize(text: string, size: number): string[] {
  const parts: string[] = [];
  for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size));
  return parts;
}
function seeded(seed: number) {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}
function randomSplit(text: string, rand: () => number, max: number): string[] {
  const parts: string[] = [];
  for (let i = 0; i < text.length;) {
    const n = 1 + Math.floor(rand() * max);
    parts.push(text.slice(i, i + n));
    i += n;
  }
  return parts;
}

const real = JSON.stringify(JSON.parse(fixture('stream-2-payload.json')));
const tricky = JSON.stringify({
  operations: [
    { type: 'a', text: 'brace } and ] and { [ inside', note: 'quote \\" and backslash \\\\ done' },
    { type: 'b', text: 'unicode é 😀 \u0000 escaped', nested: { deep: [1, [2, { x: '}' }]], e: [] } },
    { type: 'c', n: -1.5e3, t: true, f: false, z: null },
  ],
  summary: 'after: ] } "operations": [',
});
const keyLast = '{"summary":"s","meta":{"operations":[1,2,3]},"operations":[{"i":1},{"i":2}],"tail":{"x":[1]}}';
const pretty = JSON.stringify(JSON.parse(tricky), null, 2).replace(/,\n/g, ',\r\n \t');
const escapedKey = '{"\\u006fperations":[{"k":1}]}';
const payloads = { real, tricky, keyLast, pretty, escapedKey };

function expectedOps(text: string): unknown[] {
  const parsed = JSON.parse(text) as { operations: unknown[] };
  return parsed.operations;
}

describe('createOperationStream', () => {
  for (const [name, text] of Object.entries(payloads)) {
    it(`${name}: every chunk size yields exactly the parsed operations`, () => {
      const expected = expectedOps(text);
      const sizes = new Set<number>();
      for (let n = 1; n <= Math.min(text.length, 40); n += 1) sizes.add(n);
      for (const n of [64, 100, 257, 1000, text.length]) sizes.add(n);
      for (const size of sizes) {
        const { stream, out } = feed(bySize(text, size));
        expect(out, `size ${size}`).toEqual(expected);
        expect(stream.emitted).toBe(expected.length);
        expect(stream.state).toBe('complete');
      }
    });

    it(`${name}: random boundaries`, () => {
      const expected = expectedOps(text);
      const rand = seeded(7 + text.length);
      for (let round = 0; round < 60; round += 1) {
        const { stream, out } = feed(randomSplit(text, rand, 1 + (round % 17) * 9));
        expect(out).toEqual(expected);
        expect(stream.state).toBe('complete');
      }
    });
  }

  it('emits each element as soon as its closing token arrives, never early or twice', () => {
    const stream = createOperationStream();
    expect(stream.state).toBe('seeking');
    expect(stream.push('{"summary":"x","operations":[{"a":1')).toEqual([]);
    expect(stream.state).toBe('streaming');
    expect(stream.push('}')).toEqual([{ a: 1 }]);
    expect(stream.push(',{"b":"}')).toEqual([]);
    expect(stream.push('"')).toEqual([]);
    expect(stream.push('}')).toEqual([{ b: '}' }]);
    expect(stream.push('')).toEqual([]);
    expect(stream.push(']')).toEqual([]);
    expect(stream.state).toBe('complete');
    expect(stream.push(',"x":1}')).toEqual([]);
    expect(stream.emitted).toBe(2);
  });

  it('does not emit a string element before its closing quote and handles primitives', () => {
    const { stream, out } = feed(['{"operations":["a\\"', 'b", 12', '3, tr', 'ue ,[1,2], null]}']);
    expect(out).toEqual(['a"b', 123, true, [1, 2], null]);
    expect(stream.state).toBe('complete');
  });

  it('handles an empty operations array', () => {
    const { stream, out } = feed(['{"operations": [ ', ' ]}']);
    expect(out).toEqual([]);
    expect(stream.state).toBe('complete');
  });

  it('breaks on a real rejected payload that closes the root early, with a stable correct prefix', () => {
    const raw = fixture('stream-3-attempt0-broken.json');
    expect(() => JSON.parse(raw)).toThrow();
    const results = new Set<string>();
    for (const size of [1, 2, 3, 7, 50, 333, raw.length]) {
      const { stream, out } = feed(bySize(raw, size));
      expect(stream.state).toBe('broken');
      expect(stream.emitted).toBe(out.length);
      for (const op of out) expect(typeof (op as { type: unknown }).type).toBe('string');
      results.add(JSON.stringify(out));
      expect(stream.push('{"x":1}')).toEqual([]);
    }
    expect(results.size).toBe(1);
  });

  it('breaks without throwing on malformed input', () => {
    const cases = [
      '```json\n{"operations":[]}',
      '[1,2]',
      '{"operations":[{"a":1},{"b":}]}',
      '{"operations":[{"a":1]}',
      '{"operations":[{"a":1}}',
      '{"summary":1}',
      '{"operations":[{"a":1},{"b":tru}]}',
    ];
    for (const text of cases) {
      for (const size of [1, 4, text.length]) {
        const { stream } = feed(bySize(text, size));
        expect(stream.state, text).toBe('broken');
      }
    }
    const partial = feed(bySize('{"operations":[{"a":1},{"b":}]}', 3));
    expect(partial.out).toEqual([{ a: 1 }]);
  });

  it('stays seeking on truncated input before operations', () => {
    const { stream, out } = feed(['{"summary":"abc', 'def"']);
    expect(stream.state).toBe('seeking');
    expect(out).toEqual([]);
  });
});
