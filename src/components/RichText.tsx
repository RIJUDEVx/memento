const URL_PATTERN = /(https?:\/\/[^\s]+)/g;

function cleanHref(value: string): string {
  return value.replace(/[.,;:!?)\]]+$/, "");
}

export default function RichText({ text }: { text: string }) {
  const parts = text.split(URL_PATTERN);
  return (
    <>
      {parts.map((part, index) => {
        if (index % 2 === 0) return <span key={`${index}-${part.slice(0, 12)}`}>{part}</span>;
        const href = cleanHref(part);
        const trailing = part.slice(href.length);
        return (
          <span key={`${index}-${part.slice(0, 24)}`}>
            <a
              className="inline-link"
              href={href}
              target="_blank"
              rel="noreferrer noopener"
              onClick={(event) => event.stopPropagation()}
            >
              {href.replace(/^https?:\/\//, "").replace(/\/$/, "")}
            </a>
            {trailing}
          </span>
        );
      })}
    </>
  );
}
