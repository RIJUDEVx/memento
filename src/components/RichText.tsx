import { useController } from "@/components/AppContext";
import { xProfileUrl } from "@/lib/format";

const TOKEN_PATTERN = /https?:\/\/[^\s]+|@[A-Za-z0-9_]{1,30}|#[^\s#]+/g;
const TRAILING_PUNCTUATION = /[.,;:!?)\]]+$/;

function cleanTrailing(value: string): string {
  return value.replace(TRAILING_PUNCTUATION, "");
}

function renderHighlighted(
  text: string,
  highlightRegex: RegExp | null,
  prefix: string,
): React.ReactNode {
  if (!highlightRegex || !text) return text;
  const regex = new RegExp(highlightRegex.source, "giu");
  const out: React.ReactNode[] = [];
  let cursor = 0;
  let idx = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const value = match[0];
    if (!value) break;
    const pos = match.index;
    if (pos > cursor) out.push(text.slice(cursor, pos));
    out.push(
      <mark key={`${prefix}-m${idx++}`} className="search-mark">
        {value}
      </mark>,
    );
    cursor = pos + value.length;
  }
  if (out.length === 0) return text;
  if (cursor < text.length) out.push(text.slice(cursor));
  return out;
}

export default function RichText({
  text,
  highlightRegex = null,
}: {
  text: string;
  highlightRegex?: RegExp | null;
}) {
  const controller = useController();
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;

  for (const match of text.matchAll(TOKEN_PATTERN)) {
    const index = match.index ?? 0;
    const raw = match[0];
    const isUrl = raw.startsWith("http");
    const isMention = raw.startsWith("@");
    const previous = index > 0 ? text[index - 1] : " ";
    // Mentions/hashtags only count at a word boundary.
    if (!isUrl && !/\s/.test(previous) && !["(", "[", '"', "'"].includes(previous)) continue;

    const token = isUrl ? cleanTrailing(raw) : cleanTrailing(raw);
    if (!token) continue;
    const end = index + token.length;

    if (index > lastIndex) {
      const k = key++;
      nodes.push(renderHighlighted(text.slice(lastIndex, index), highlightRegex, `t${k}`));
    }
    const k = key++;
    if (isUrl) {
      const display = token.replace(/^https?:\/\//, "").replace(/\/$/, "");
      nodes.push(
        <a
          key={k}
          className="inline-link"
          href={token}
          target="_blank"
          rel="noreferrer noopener"
          onClick={(event) => event.stopPropagation()}
        >
          {renderHighlighted(display, highlightRegex, `u${k}`)}
        </a>,
      );
    } else if (isMention) {
      nodes.push(
        <a
          key={k}
          className="inline-link"
          href={xProfileUrl(token.slice(1))}
          target="_blank"
          rel="noreferrer noopener"
          onClick={(event) => event.stopPropagation()}
        >
          {renderHighlighted(token, highlightRegex, `a${k}`)}
        </a>,
      );
    } else {
      nodes.push(
        <button
          key={k}
          type="button"
          className="inline-link hashtag-link"
          title={`Filter by ${token}`}
          onClick={(event) => {
            event.stopPropagation();
            controller.setQuery({ search: token });
          }}
        >
          {renderHighlighted(token, highlightRegex, `h${k}`)}
        </button>,
      );
    }
    lastIndex = end;
  }
  if (lastIndex < text.length) {
    nodes.push(renderHighlighted(text.slice(lastIndex), highlightRegex, `e${key}`));
  }

  return <>{nodes}</>;
}
