import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import type { ComponentProps } from "react";

import { cx } from "./cx";

export const GlassPopover = Popover;

type TriggerProps = ComponentProps<typeof PopoverTrigger>;
export function GlassPopoverTrigger({ className, ...props }: TriggerProps) {
  return (
    <PopoverTrigger
      {...props}
      className={
        typeof className === "function"
          ? (state) => cx("ui-popover-trigger", className(state))
          : cx("ui-popover-trigger", className)
      }
    />
  );
}

type ContentProps = ComponentProps<typeof PopoverContent>;
export function GlassPopoverContent({ className, ...props }: ContentProps) {
  return (
    <PopoverContent
      {...props}
      className={
        typeof className === "function"
          ? (state) => cx("glass-overlay ui-popover", className(state))
          : cx("glass-overlay ui-popover", className)
      }
    />
  );
}
