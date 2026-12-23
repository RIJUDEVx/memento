import { useController } from "@/components/AppContext";
import { xProfileUrl } from "@/lib/format";

const TOKEN_PATTERN = /https?:\/\/[^\s]+|@[A-Za-z0-9_]{1,30}|#[^\s#]+/g;
const TRAILING_PUNCTUATION = /[.,;:!?)\]]+$/;

function cleanTrailing(value: string): string {
  return value.replace(TRAILING_PUNCTUATION, "");
}

export default function RichText({ text }: { text: string }) {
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

    if (index > lastIndex) nodes.push(text.slice(lastIndex, index));
    if (isUrl) {
      nodes.push(
        <a
          key={key++}
          className="inline-link"
          href={token}
          target="_blank"
          rel="noreferrer noopener"
          onClick={(event) => event.stopPropagation()}
        >
          {token.replace(/^https?:\/\//, "").replace(/\/$/, "")}
        </a>,
      );
    } else if (isMention) {
      nodes.push(
        <a
          key={key++}
          className="inline-link"
          href={xProfileUrl(token.slice(1))}
          target="_blank"
          rel="noreferrer noopener"
          onClick={(event) => event.stopPropagation()}
        >
          {token}
        </a>,
      );
    } else {
      nodes.push(
        <button
          key={key++}
          type="button"
          className="inline-link hashtag-link"
          title={`Filter by ${token}`}
          onClick={(event) => {
            event.stopPropagation();
            controller.setQuery({ search: token });
          }}
        >
          {token}
        </button>,
      );
    }
    lastIndex = end;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));

  return <>{nodes}</>;
}
