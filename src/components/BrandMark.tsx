/** Memento's mark: a bookmark ribbon inside a rounded tile. */
export default function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      className="brand-mark"
      width={size}
      height={size}
      viewBox="0 0 28 28"
      aria-hidden="true"
      focusable="false"
    >
      <rect
        x="1"
        y="1"
        width="26"
        height="26"
        rx="8"
        fill="var(--accent-soft)"
        stroke="var(--accent)"
        strokeWidth="1.5"
      />
      <path
        d="M9.5 7.5h9a1.5 1.5 0 0 1 1.5 1.5v11.2a.6.6 0 0 1-.96.48L14 16.9l-5.04 3.78a.6.6 0 0 1-.96-.48V9a1.5 1.5 0 0 1 1.5-1.5Z"
        fill="var(--accent)"
      />
      <circle cx="14" cy="12.4" r="1.7" fill="var(--accent-contrast)" />
    </svg>
  );
}
