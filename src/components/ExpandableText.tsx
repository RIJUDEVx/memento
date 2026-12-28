import { useId, useState } from "react";

import RichText from "@/components/RichText";

function isLongText(text: string, compact: boolean): boolean {
  const maxChars = compact ? 180 : 280;
  const maxLines = compact ? 4 : 6;
  if (text.length > maxChars) return true;
  let lines = 1;
  for (const ch of text) {
    if (ch === "\n") lines += 1;
  }
  return lines > maxLines;
}

/** X-style truncation: long posts collapse behind Show more / Show less. */
export default function ExpandableText({
  text,
  compact = false,
  className,
  lang,
  highlightRegex = null,
}: {
  text: string;
  compact?: boolean;
  className?: string;
  lang?: string | null;
  highlightRegex?: RegExp | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();
  const long = isLongText(text, compact);
  const langAttr = lang ? lang : undefined;
  if (!long) {
    return (
      <div className={className} lang={langAttr} dir="auto">
        <RichText text={text} highlightRegex={highlightRegex} />
      </div>
    );
  }
  return (
    <div className={className} lang={langAttr} dir="auto">
      <div
        id={bodyId}
        className={`expandable-text ${compact ? "is-compact" : ""} ${expanded ? "is-expanded" : ""}`}
      >
        <RichText text={text} highlightRegex={highlightRegex} />
      </div>
      <button
        type="button"
        className="show-more"
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={(event) => {
          event.stopPropagation();
          setExpanded((value) => !value);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        {expanded ? "Show less" : "Show more"}
      </button>
    </div>
  );
}
