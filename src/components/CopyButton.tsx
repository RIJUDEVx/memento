import { useCallback, useRef, useState } from "react";

import Icon from "@/components/Icon";

export default function CopyButton({
  value,
  label = "Copy",
  copiedLabel = "Copied",
  className = "btn btn-sm btn-ghost",
  iconSize = 13,
  onCopied,
}: {
  value: string;
  label?: string;
  copiedLabel?: string;
  className?: string;
  iconSize?: number;
  onCopied?: () => void;
}) {
  const [state, setState] = useState<"idle" | "copied" | "error">("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const buttonRef = useCallback((node: HTMLButtonElement | null) => {
    if (!node) return;
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const handleCopy = async () => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(value);
      setState("copied");
      onCopied?.();
    } catch {
      setState("error");
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setState("idle");
    }, 1800);
  };

  return (
    <button
      ref={buttonRef}
      type="button"
      className={className}
      onClick={(event) => {
        event.stopPropagation();
        void handleCopy();
      }}
    >
      <Icon name={state === "copied" ? "tick" : "copy"} size={iconSize} />
      <span>{state === "copied" ? copiedLabel : state === "error" ? "Copy failed" : label}</span>
    </button>
  );
}
