/**
 * Incremental extraction of `operations[]` elements from a streamed JSON object.
 *
 * Pure: no node or browser imports. Feed raw text chunks (model JSON deltas) to `push`; each
 * complete array element of the top-level `operations` key is returned exactly once, as soon as
 * its closing token arrives. Elements are raw parsed JSON values; the caller validates them.
 *
 * Failure policy: an unparseable element, mismatched brackets, a non-object root, or a root that
 * closes without an `operations` array moves the stream to `broken`. It then never emits again
 * and never throws. Elements already emitted stay valid JSON, but a broken stream means the
 * overall payload is untrustworthy: treat emitted values as a draft only.
 */
export type OperationStreamState = 'seeking' | 'streaming' | 'complete' | 'broken';

export type OperationStream = {
  push(chunk: string): unknown[];
  readonly state: OperationStreamState;
  readonly emitted: number;
};

const OPERATIONS_KEY = 'operations';

export function createOperationStream(): OperationStream {
  let state: OperationStreamState = 'seeking';
  let emitted = 0;
  const stack: string[] = [];
  let inString = false;
  let escape = false;
  let expectKey = false; // root object: next string is a key
  let keyBuf: string | null = null; // raw (still escaped) key text being collected
  let pendingKey: string | null = null; // key read, waiting for ':' or its value
  let afterColon = false; // root object: the next token is the value of pendingKey
  let elem: string | null = null; // raw text of the array element in progress
  let out: unknown[] = [];

  const isLiteralElem = () => elem !== null && elem[0] !== '{' && elem[0] !== '[' && elem[0] !== '"';

  function breakStream(): void {
    state = 'broken';
    elem = null;
  }

  function finishElement(): void {
    const raw = elem;
    elem = null;
    if (raw === null) return;
    try {
      out.push(JSON.parse(raw) as unknown);
      emitted += 1;
    } catch {
      breakStream();
    }
  }

  function step(c: string): void {
    if (inString) {
      if (elem !== null) elem += c;
      if (escape) {
        escape = false;
        if (keyBuf !== null) keyBuf += c;
      } else if (c === '\\') {
        escape = true;
        if (keyBuf !== null) keyBuf += c;
      } else if (c === '"') {
        inString = false;
        if (keyBuf !== null) {
          try {
            pendingKey = JSON.parse(`"${keyBuf}"`) as string;
          } catch {
            breakStream();
          }
          keyBuf = null;
          expectKey = false;
        } else if (state === 'streaming' && stack.length === 2 && elem !== null && elem[0] === '"') {
          finishElement();
        }
      } else if (keyBuf !== null) {
        keyBuf += c;
      }
      return;
    }

    const isSpace = c === ' ' || c === '\n' || c === '\r' || c === '\t';
    if (isSpace) {
      if (isLiteralElem() && stack.length === 2) finishElement();
      else if (elem !== null) elem += c;
      return;
    }

    if (stack.length === 0) {
      // Only a root object is acceptable (no fences, no prose).
      if (c !== '{') return breakStream();
      stack.push('{');
      expectKey = true;
      return;
    }

    switch (c) {
      case '"': {
        inString = true;
        if (state === 'streaming' && stack.length === 2 && elem === null) elem = '"';
        else if (elem !== null) elem += c;
        else if (state === 'seeking' && stack.length === 1) {
          if (expectKey) keyBuf = '';
          else afterColon = false;
        }
        return;
      }
      case '{':
      case '[': {
        if (state === 'seeking' && stack.length === 1 && afterColon) {
          afterColon = false;
          if (c === '[' && pendingKey === OPERATIONS_KEY) {
            stack.push(c);
            state = 'streaming';
            return;
          }
        } else if (state === 'streaming' && stack.length === 2 && elem === null) {
          elem = c;
          stack.push(c);
          return;
        }
        stack.push(c);
        if (elem !== null) elem += c;
        return;
      }
      case '}':
      case ']': {
        if (isLiteralElem() && stack.length === 2) {
          finishElement();
          if (state === 'broken') return;
        }
        const open = stack[stack.length - 1];
        if ((c === '}' && open !== '{') || (c === ']' && open !== '[')) return breakStream();
        const wasArray = state === 'streaming' && stack.length === 2 && elem === null;
        stack.pop();
        if (wasArray) {
          state = 'complete';
          return;
        }
        if (elem !== null) {
          elem += c;
          if (stack.length === 2 && state === 'streaming') finishElement();
        } else if (stack.length === 0) {
          // Root closed without an operations array.
          breakStream();
        }
        return;
      }
      case ',': {
        if (state === 'streaming' && stack.length === 2) {
          if (isLiteralElem()) finishElement();
          else if (elem !== null) breakStream(); // cannot happen: containers finish on close
        } else if (state === 'seeking' && stack.length === 1) {
          expectKey = true;
          pendingKey = null;
          afterColon = false;
        } else if (elem !== null) elem += c;
        return;
      }
      case ':': {
        if (state === 'seeking' && stack.length === 1 && pendingKey !== null) afterColon = true;
        else if (elem !== null) elem += c;
        return;
      }
      default: {
        if (elem !== null) elem += c;
        else if (state === 'streaming' && stack.length === 2) elem = c;
        else if (state === 'seeking' && stack.length === 1) afterColon = false;
      }
    }
  }

  return {
    push(chunk: string): unknown[] {
      out = [];
      for (let i = 0; i < chunk.length && state !== 'broken' && state !== 'complete'; i += 1) {
        step(chunk[i]!);
      }
      return out;
    },
    get state() { return state; },
    get emitted() { return emitted; },
  };
}
