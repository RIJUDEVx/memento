import type { QueryDescriptor, SourceId } from "./types";

/**
 * X's TanStack Start pages ship their hydration data as a seroval stream:
 *
 *   (self.$R=self.$R||{})["tsr"]=[]; ... $_TSR.router=($R=>$R[0]={...})($R["tsr"])
 *
 * This module reads the data subset of those inline scripts without running
 * any code: object and array literals, strings, numbers, booleans, null,
 * `$R[n]=value` assignments and `$R[n]` references. Every other expression is
 * skipped by balanced scanning and reads as `undefined`. No eval, no Function,
 * no script element.
 */

export type Dict = Record<string, unknown>;

export const isDict = (value: unknown): value is Dict =>
  value !== null && typeof value === "object" && !Array.isArray(value);

class Reader {
  pos = 0;
  constructor(
    readonly src: string,
    readonly refs: Map<number, unknown>,
  ) {}

  peek(): string {
    return this.src[this.pos] ?? "";
  }

  ws(): void {
    const { src } = this;
    while (this.pos < src.length) {
      const ch = src[this.pos];
      if (ch === " " || ch === "\n" || ch === "\t" || ch === "\r") {
        this.pos += 1;
      } else if (ch === "/" && src[this.pos + 1] === "/") {
        const end = src.indexOf("\n", this.pos);
        this.pos = end < 0 ? src.length : end;
      } else if (ch === "/" && src[this.pos + 1] === "*") {
        const end = src.indexOf("*/", this.pos + 2);
        this.pos = end < 0 ? src.length : end + 2;
      } else {
        break;
      }
    }
  }

  startsWith(text: string): boolean {
    return this.src.startsWith(text, this.pos);
  }

  eat(text: string): boolean {
    this.ws();
    if (!this.startsWith(text)) return false;
    this.pos += text.length;
    return true;
  }

  /** `a, b, c` → c. Used inside parentheses and as an arrow-free body. */
  sequence(): unknown {
    let value = this.expr();
    while (this.eat(",")) value = this.expr();
    return value;
  }

  expr(): unknown {
    this.ws();
    if (this.arrowAhead()) {
      this.skipArrow();
      return undefined;
    }
    let value = this.primary();
    // Postfix: member access and calls. Calls never run; they read as undefined
    // unless they are the one data-building call seroval emits.
    for (;;) {
      this.ws();
      const ch = this.peek();
      if (ch === "." && this.src[this.pos + 1] !== ".") {
        this.pos += 1;
        const name = this.ident();
        value = isDict(value) ? value[name] : undefined;
      } else if (ch === "(") {
        this.skipBalanced();
        value = undefined;
      } else if (ch === "[" && value !== undefined) {
        this.pos += 1;
        const key = this.sequence();
        this.eat("]");
        value = isDict(value) || Array.isArray(value) ? (value as Dict)[String(key)] : undefined;
      } else {
        break;
      }
    }
    return value;
  }

  primary(): unknown {
    this.ws();
    const { src } = this;
    const ch = this.peek();
    if (ch === '"' || ch === "'") return this.string();
    if (ch === "{") return this.object({});
    if (ch === "[") return this.array([]);
    if (ch === "(") {
      this.pos += 1;
      const value = this.sequence();
      this.eat(")");
      return value;
    }
    if (ch === "!") {
      this.pos += 1;
      return !this.primary();
    }
    if (ch === "-" || ch === "+" || ch === "." || (ch >= "0" && ch <= "9")) return this.number();
    if (this.startsWith("$R[")) return this.ref();
    if (this.startsWith("void ")) {
      this.pos += 5;
      this.primary();
      return undefined;
    }
    if (this.startsWith("Object.assign(Object.create(null),")) {
      this.pos += "Object.assign(Object.create(null),".length;
      const value = this.expr();
      this.eat(")");
      return isDict(value) ? { ...value } : {};
    }
    if (this.startsWith("new Date(")) {
      this.pos += "new Date(".length;
      const value = this.expr();
      this.eat(")");
      return typeof value === "string" ? value : undefined;
    }
    if (this.startsWith("new ")) {
      this.pos += 4;
      this.ident();
      this.ws();
      if (this.peek() === "(") this.skipBalanced();
      return undefined;
    }
    const name = this.ident();
    if (name === "true") return true;
    if (name === "false") return false;
    if (name === "null") return null;
    if (name === "NaN") return Number.NaN;
    if (name === "Infinity") return Number.POSITIVE_INFINITY;
    if (!name) this.pos = Math.min(src.length, this.pos + 1);
    return undefined;
  }

  ident(): string {
    this.ws();
    const start = this.pos;
    while (this.pos < this.src.length && /[\w$]/.test(this.src[this.pos])) this.pos += 1;
    return this.src.slice(start, this.pos);
  }

  ref(): unknown {
    this.pos += 3; // $R[
    const index = Number(this.number());
    this.eat("]");
    this.ws();
    // `$R[n]=value`, but not `$R[n]==` or `$R[n]=>`.
    if (this.peek() === "=" && this.src[this.pos + 1] !== "=" && this.src[this.pos + 1] !== ">") {
      this.pos += 1;
      this.ws();
      const ch = this.peek();
      // Register containers before filling them so self-references resolve.
      if (ch === "{" && !this.arrowAhead()) {
        const target: Dict = {};
        this.refs.set(index, target);
        return this.object(target);
      }
      if (ch === "[") {
        const target: unknown[] = [];
        this.refs.set(index, target);
        return this.array(target);
      }
      const value = this.expr();
      this.refs.set(index, value);
      return value;
    }
    return this.refs.get(index);
  }

  object(target: Dict): Dict {
    this.pos += 1; // {
    for (;;) {
      this.ws();
      if (this.eat("}")) return target;
      const ch = this.peek();
      let key: string;
      if (ch === '"' || ch === "'") key = this.string();
      else if (ch >= "0" && ch <= "9") key = String(this.number());
      else key = this.ident();
      this.ws();
      if (key && this.peek() === ":") {
        this.pos += 1;
        const value = this.expr();
        if (key !== "__proto__") target[key] = value;
      } else {
        // Method shorthand, spread, getters: not data. Skip to the next entry.
        this.skipUntil(",}");
      }
      this.ws();
      if (this.eat(",")) continue;
      if (this.eat("}")) return target;
      if (this.pos >= this.src.length) return target;
      this.skipUntil(",}");
    }
  }

  array(target: unknown[]): unknown[] {
    this.pos += 1; // [
    for (;;) {
      this.ws();
      if (this.eat("]")) return target;
      if (this.peek() === ",") {
        this.pos += 1;
        target.push(undefined);
        continue;
      }
      target.push(this.expr());
      this.ws();
      if (this.eat(",")) continue;
      if (this.eat("]")) return target;
      if (this.pos >= this.src.length) return target;
      this.skipUntil(",]");
    }
  }

  number(): number {
    this.ws();
    const match = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i.exec(
      this.src.slice(this.pos, this.pos + 40),
    );
    if (!match) {
      this.pos += 1;
      return Number.NaN;
    }
    this.pos += match[0].length;
    return Number(match[0]);
  }

  string(): string {
    const { src } = this;
    const quote = src[this.pos];
    this.pos += 1;
    let out = "";
    let chunk = this.pos;
    while (this.pos < src.length) {
      const ch = src[this.pos];
      if (ch === quote) {
        out += src.slice(chunk, this.pos);
        this.pos += 1;
        return out;
      }
      if (ch !== "\\") {
        this.pos += 1;
        continue;
      }
      out += src.slice(chunk, this.pos);
      const next = src[this.pos + 1] ?? "";
      this.pos += 2;
      switch (next) {
        case "n":
          out += "\n";
          break;
        case "t":
          out += "\t";
          break;
        case "r":
          out += "\r";
          break;
        case "b":
          out += "\b";
          break;
        case "f":
          out += "\f";
          break;
        case "v":
          out += "\v";
          break;
        case "0":
          out += "\0";
          break;
        case "x": {
          out += String.fromCharCode(Number.parseInt(src.slice(this.pos, this.pos + 2), 16));
          this.pos += 2;
          break;
        }
        case "u": {
          if (src[this.pos] === "{") {
            const end = src.indexOf("}", this.pos);
            if (end < 0) {
              out += "\uFFFD";
              this.pos = src.length;
              break;
            }
            const code = Number.parseInt(src.slice(this.pos + 1, end), 16);
            const safe = Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? code : 0xfffd;
            out += String.fromCodePoint(safe);
            this.pos = end + 1;
          } else {
            const code = Number.parseInt(src.slice(this.pos, this.pos + 4), 16);
            out += String.fromCharCode(Number.isFinite(code) ? code : 0xfffd);
            this.pos += 4;
          }
          break;
        }
        case "\r":
          if (src[this.pos] === "\n") this.pos += 1;
          break;
        case "\n":
          break;
        default:
          out += next;
      }
      chunk = this.pos;
    }
    return out + src.slice(chunk);
  }

  /** Is an arrow function's parameter list (`x =>`, `(a, b) =>`) next? */
  arrowAhead(): boolean {
    const save = this.pos;
    let result = false;
    if (this.peek() === "(") {
      this.skipBalanced();
      this.ws();
      result = this.startsWith("=>");
    } else if (/[A-Za-z_$]/.test(this.peek()) && !this.startsWith("$R[")) {
      this.ident();
      this.ws();
      result = this.startsWith("=>");
    }
    this.pos = save;
    return result;
  }

  skipArrow(): void {
    if (this.peek() === "(") this.skipBalanced();
    else this.ident();
    this.eat("=>");
    this.ws();
    if (this.peek() === "{") this.skipBalanced();
    else this.skipUntil(",)}]");
  }

  /** Skip one bracketed group starting at the current `(`, `[` or `{`. */
  skipBalanced(): void {
    const open = this.peek();
    const close = open === "(" ? ")" : open === "[" ? "]" : "}";
    this.pos += 1;
    this.skipUntil(close);
    this.pos += 1;
  }

  /** Advance to the next char in `stops` at depth 0, skipping strings and comments. */
  skipUntil(stops: string): void {
    const { src } = this;
    let depth = 0;
    while (this.pos < src.length) {
      const ch = src[this.pos];
      if (depth === 0 && stops.includes(ch)) return;
      if (ch === '"' || ch === "'") {
        this.string();
        continue;
      }
      if (ch === "`") {
        this.template();
        continue;
      }
      if (ch === "/" && (src[this.pos + 1] === "/" || src[this.pos + 1] === "*")) {
        this.ws();
        continue;
      }
      if (ch === "(" || ch === "[" || ch === "{") depth += 1;
      else if (ch === ")" || ch === "]" || ch === "}") depth -= 1;
      if (depth < 0) return;
      this.pos += 1;
    }
  }

  template(): void {
    const { src } = this;
    this.pos += 1;
    while (this.pos < src.length) {
      const ch = src[this.pos];
      if (ch === "\\") {
        this.pos += 2;
      } else if (ch === "`") {
        this.pos += 1;
        return;
      } else if (ch === "$" && src[this.pos + 1] === "{") {
        this.pos += 1;
        this.skipBalanced();
      } else {
        this.pos += 1;
      }
    }
  }
}

function skipTemplate(src: string, start: number): number {
  let index = start + 1;
  while (index < src.length) {
    if (src[index] === "\\") index += 2;
    else if (src[index] === "`") return index + 1;
    else index += 1;
  }
  return src.length;
}

/** Find `$R=>` outside string literals and comments. */
function findArrowStart(text: string, from: number): number {
  let index = from;
  while (index < text.length) {
    const ch = text[index];
    if (ch === '"' || ch === "'") {
      const read = readJsString(text, index);
      index = read ? read.end : text.length;
      continue;
    }
    if (ch === "`") {
      index = skipTemplate(text, index);
      continue;
    }
    if (ch === "/" && text[index + 1] === "/") {
      const newline = text.indexOf("\n", index);
      index = newline < 0 ? text.length : newline;
      continue;
    }
    if (ch === "/" && text[index + 1] === "*") {
      const end = text.indexOf("*/", index + 2);
      index = end < 0 ? text.length : end + 2;
      continue;
    }
    if (text.startsWith("$R=>", index)) return index;
    index += 1;
  }
  return -1;
}

/**
 * Read every `$R=>…` body in the stream-part scripts, sharing one reference
 * table across parts. Returns the first router state (`$R[0]`), or null.
 */
export function parseTsrStream(scripts: readonly string[]): Dict | null {
  const refs = new Map<number, unknown>();
  let router: Dict | null = null;
  for (const text of scripts) {
    let from = 0;
    for (;;) {
      const at = findArrowStart(text, from);
      if (at < 0) break;
      const reader = new Reader(text, refs);
      reader.pos = at + 4;
      const value = reader.sequence();
      if (!router && isDict(value)) router = value;
      from = Math.max(reader.pos, at + 4);
    }
  }
  if (router) return router;
  const root = refs.get(0);
  return isDict(root) ? root : null;
}

/** `<script data-tsr-stream-part>` bodies inside a fetched page's HTML. */
export function tsrScriptsFromHtml(html: string): string[] {
  const scripts: string[] = [];
  const pattern = /<script\b[^>]*\bdata-tsr-stream-part\b[^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(pattern)) scripts.push(match[1]);
  return scripts;
}

export interface TsrInspection {
  queries: Partial<Record<SourceId, QueryDescriptor>>;
  payloads: unknown[];
}

function walkObjects(
  value: unknown,
  visit: (dict: Dict) => boolean | void,
  depth = 0,
  seen = new Set<unknown>(),
): void {
  if (depth > 40 || value === null || typeof value !== "object" || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) walkObjects(item, visit, depth + 1, seen);
    return;
  }
  const dict = value as Dict;
  if (visit(dict) === false) return;
  for (const child of Object.values(dict)) walkObjects(child, visit, depth + 1, seen);
}

const SOURCE_BY_QUERY_NAME: Record<string, SourceId> = {
  BookmarkTimeline: "bookmarks",
  likesQuery: "likes",
};

export function extractQueries(router: Dict | null): Partial<Record<SourceId, QueryDescriptor>> {
  const queries: Partial<Record<SourceId, QueryDescriptor>> = {};
  if (!router) return queries;
  walkObjects(router, (dict) => {
    const name = typeof dict.name === "string" ? dict.name : "";
    const source = SOURCE_BY_QUERY_NAME[name];
    if (!source || queries[source]) return;
    const id = typeof dict.id === "string" ? dict.id : "";
    if (!/^[A-Za-z0-9_-]+$/.test(id)) return;
    const variables = isDict(dict.variables) ? { ...dict.variables } : {};
    queries[source] = { id, name, variables };
  });
  return queries;
}

/** Decode one JavaScript string literal starting at the opening quote. */
function readJsString(src: string, start: number): { value: string; end: number } | null {
  if (src[start] !== '"' && src[start] !== "'") return null;
  const quote = src[start];
  let index = start + 1;
  let raw = "";
  while (index < src.length) {
    const ch = src[index];
    if (ch === quote) {
      try {
        const value =
          quote === '"'
            ? (JSON.parse(`"${raw.replace(/\\'/g, "'")}"`) as string)
            : raw.replace(/\\(['"\\])/g, "$1");
        return { value, end: index + 1 };
      } catch {
        return { value: raw, end: index + 1 };
      }
    }
    if (ch === "\\") {
      const next = src[index + 1] ?? "";
      if (next === "x") {
        raw += `\\u00${src.slice(index + 2, index + 4)}`;
        index += 4;
        continue;
      }
      if (next === "u" && src[index + 2] === "{") {
        const close = src.indexOf("}", index + 3);
        if (close > 0) {
          const code = Number.parseInt(src.slice(index + 3, close), 16);
          const safe = Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? code : 0xfffd;
          raw += JSON.stringify(String.fromCodePoint(safe)).slice(1, -1);
          index = close + 1;
          continue;
        }
      }
      if (next === "\n" || next === "\r") {
        index += next === "\r" && src[index + 2] === "\n" ? 3 : 2;
        continue;
      }
      raw += ch + next;
      index += 2;
      continue;
    }
    raw += ch;
    index += 1;
  }
  return null;
}

/** Every serialized GraphQL response embedded as a `value:"…"` string in inline scripts. */
export function extractGraphqlPayloads(scripts: readonly string[]): unknown[] {
  const payloads: unknown[] = [];
  const seen = new Set<string>();
  for (const text of scripts) {
    let from = 0;
    for (;;) {
      const at = text.indexOf('value:"', from);
      if (at < 0) break;
      const read = readJsString(text, at + 6);
      if (!read) {
        from = at + 7;
        continue;
      }
      from = read.end;
      const value = read.value.trim();
      if (!value.startsWith("{") || !value.includes('"data"') || seen.has(value)) continue;
      seen.add(value);
      try {
        const parsed: unknown = JSON.parse(value);
        if (isDict(parsed) && isDict(parsed.data)) payloads.push(parsed);
      } catch {
        // Not JSON; ignore this string.
      }
    }
  }
  return payloads;
}

/** Read query descriptors and GraphQL payloads from captured inline scripts. */
export function inspectTsrScripts(scripts: readonly string[]): TsrInspection {
  const streamScripts = scripts.filter(
    (text) => text.includes("$_TSR") || text.includes("$R[0]") || text.includes("$R=>"),
  );
  const router = parseTsrStream(streamScripts);
  return { queries: extractQueries(router), payloads: extractGraphqlPayloads(scripts) };
}

/** Inline script texts from fetched HTML (no script execution). */
export function inlineScriptsFromHtml(html: string): string[] {
  const scripts: string[] = [];
  const pattern = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(pattern)) {
    const attrs = match[1] ?? "";
    if (/\bsrc\s*=/.test(attrs)) continue;
    const text = match[2] ?? "";
    if (text) scripts.push(text);
  }
  return scripts;
}
