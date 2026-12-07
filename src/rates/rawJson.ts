/**
 * Minimal JSON reader that keeps every number as its exact source text.
 * Rates must never pass through a float (ADR-012 decimal-string rates), and JSON.parse
 * converts numbers to IEEE doubles before the caller can see the original digits.
 * Strings, arrays, objects and literals behave as in JSON.parse.
 */
export class JsonNumberLexeme {
  constructor(readonly lexeme: string) {}
}

const NUMBER_PATTERN = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const WHITESPACE = new Set([' ', '\t', '\n', '\r']);
const SIMPLE_ESCAPES: Record<string, string> = {
  '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t',
};

export function parseJsonPreservingNumbers(text: string): unknown {
  const reader = new JsonReader(text);
  const value = reader.readValue();
  reader.skipWhitespace();
  if (!reader.atEnd()) throw new SyntaxError('Unexpected trailing characters');
  return value;
}

/** Objects are created without a prototype so keys such as "__proto__" stay plain data. */
class JsonReader {
  private pos = 0;

  constructor(private readonly text: string) {}

  atEnd(): boolean {
    return this.pos >= this.text.length;
  }

  skipWhitespace(): void {
    while (!this.atEnd() && WHITESPACE.has(this.text[this.pos])) this.pos++;
  }

  readValue(): unknown {
    this.skipWhitespace();
    switch (this.text[this.pos]) {
      case '{': return this.readObject();
      case '[': return this.readArray();
      case '"': return this.readString();
      case 't': return this.readLiteral('true', true);
      case 'f': return this.readLiteral('false', false);
      case 'n': return this.readLiteral('null', null);
      default: return this.readNumber();
    }
  }

  private readLiteral<T>(word: string, value: T): T {
    if (!this.text.startsWith(word, this.pos)) throw new SyntaxError('Invalid literal');
    this.pos += word.length;
    return value;
  }

  private readNumber(): JsonNumberLexeme {
    NUMBER_PATTERN.lastIndex = this.pos;
    const match = NUMBER_PATTERN.exec(this.text);
    if (match === null) throw new SyntaxError('Invalid value');
    this.pos += match[0].length;
    return new JsonNumberLexeme(match[0]);
  }

  private readString(): string {
    this.expect('"');
    let out = '';
    for (;;) {
      if (this.atEnd()) throw new SyntaxError('Unterminated string');
      const ch = this.text[this.pos++];
      if (ch === '"') return out;
      if (ch < ' ') throw new SyntaxError('Control character in string');
      if (ch !== '\\') {
        out += ch;
        continue;
      }
      out += this.readEscape();
    }
  }

  private readEscape(): string {
    const esc = this.text[this.pos++];
    if (esc === 'u') {
      const hex = this.text.slice(this.pos, this.pos + 4);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new SyntaxError('Invalid unicode escape');
      this.pos += 4;
      return String.fromCharCode(parseInt(hex, 16));
    }
    if (esc !== undefined && Object.prototype.hasOwnProperty.call(SIMPLE_ESCAPES, esc)) {
      return SIMPLE_ESCAPES[esc];
    }
    throw new SyntaxError('Invalid escape sequence');
  }

  private readArray(): unknown[] {
    this.expect('[');
    const items: unknown[] = [];
    this.skipWhitespace();
    if (this.text[this.pos] === ']') {
      this.pos++;
      return items;
    }
    for (;;) {
      items.push(this.readValue());
      this.skipWhitespace();
      const ch = this.text[this.pos++];
      if (ch === ']') return items;
      if (ch !== ',') throw new SyntaxError('Expected , or ]');
    }
  }

  private readObject(): Record<string, unknown> {
    this.expect('{');
    const obj: Record<string, unknown> = Object.create(null);
    this.skipWhitespace();
    if (this.text[this.pos] === '}') {
      this.pos++;
      return obj;
    }
    for (;;) {
      this.skipWhitespace();
      const key = this.readString();
      this.skipWhitespace();
      this.expect(':');
      obj[key] = this.readValue();
      this.skipWhitespace();
      const ch = this.text[this.pos++];
      if (ch === '}') return obj;
      if (ch !== ',') throw new SyntaxError('Expected , or }');
    }
  }

  private expect(ch: string): void {
    if (this.text[this.pos] !== ch) throw new SyntaxError(`Expected ${ch}`);
    this.pos++;
  }
}
