/**
 * BOUNDED NEWLINE FRAMING (PD-MCP-006; ADR-0069 point 14). ACP and the product's own ACP link are newline-delimited
 * JSON, one message a line, and a line comes from a party this product does not control: a client on the bridge's
 * standard input, a bridge on the endpoint's socket. The framer splits a byte stream on `\n` (a `\r` before it is
 * dropped), carries a line across chunks and decodes it as UTF-8 only when it is complete, so a character split between
 * two chunks survives. A line longer than `maxBytes` is reported ONCE through `onOversize` (with the byte count at which
 * it crossed the bound) and discarded up to its newline WITHOUT being held: the framer never keeps more than
 * `maxBytes + 1` bytes of one line, however long the line or the stream. An empty line is skipped — Electron writes a lone
 * CRLF on its standard output on some platforms before any JavaScript runs.
 */
export interface LineFramer {
  /** Consumes a chunk; delivers each complete line it ends. */
  push(chunk: Uint8Array): void;
  /** The stream ended: a last line with no newline is delivered (or reported as oversize). */
  end(): void;
  /** The bytes held for the line in progress — never more than `maxBytes + 1`. */
  pendingBytes(): number;
}

export interface LineFramerOptions {
  readonly maxBytes: number;
  readonly onLine: (line: string) => void;
  readonly onOversize: (bytesSeen: number) => void;
}

const LF = 0x0a;
const CR = 0x0d;

export function createLineFramer(options: LineFramerOptions): LineFramer {
  const { maxBytes, onLine, onOversize } = options;
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let held: Uint8Array[] = [];
  let heldBytes = 0;
  /** True while a line has crossed the bound: its bytes are dropped until its newline. */
  let discarding = false;

  const deliver = (): void => {
    const total = new Uint8Array(heldBytes);
    let at = 0;
    for (const part of held) { total.set(part, at); at += part.byteLength; }
    held = [];
    heldBytes = 0;
    const end = total.byteLength > 0 && total[total.byteLength - 1] === CR ? total.byteLength - 1 : total.byteLength;
    if (end === 0) return;
    onLine(decoder.decode(total.subarray(0, end)));
  };

  /** The held line's length without a trailing CR, which the LF after it removes. */
  const contentBytes = (): number => {
    const last = held[held.length - 1];
    return last !== undefined && last[last.byteLength - 1] === CR ? heldBytes - 1 : heldBytes;
  };

  const take = (part: Uint8Array): void => {
    if (discarding || part.byteLength === 0) return;
    if (heldBytes + part.byteLength > maxBytes + 1) {
      // One byte past the bound is allowed only for a CR that the LF after it removes; anything more is oversize.
      onOversize(maxBytes + 1);
      held = [];
      heldBytes = 0;
      discarding = true;
      return;
    }
    held.push(part.slice());
    heldBytes += part.byteLength;
  };

  return {
    push(chunk: Uint8Array): void {
      let start = 0;
      let lf = chunk.indexOf(LF, start);
      while (lf !== -1) {
        take(chunk.subarray(start, lf));
        if (discarding) discarding = false;
        else if (contentBytes() > maxBytes) {
          onOversize(heldBytes);
          held = [];
          heldBytes = 0;
        } else deliver();
        start = lf + 1;
        lf = chunk.indexOf(LF, start);
      }
      take(chunk.subarray(start));
    },
    end(): void {
      if (discarding) { discarding = false; return; }
      if (contentBytes() > maxBytes) { onOversize(heldBytes); held = []; heldBytes = 0; return; }
      if (heldBytes > 0) deliver();
    },
    pendingBytes(): number {
      return heldBytes;
    },
  };
}
