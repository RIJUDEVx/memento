import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import type { ComponentProps, ReactNode } from "react";

import { cx } from "./cx";

type WithStringClass<P> = Omit<P, "className"> & { className?: string };

/** Controlled dialog. Esc, outside presses and GlassDialogClose report through onOpenChange. */
export function GlassDialog({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {children}
    </Dialog>
  );
}

/** The dim backdrop and glass panel. Both animate through the SDK's style attributes. */
export function GlassDialogContent({
  size = "md",
  placement = "top",
  className,
  ...props
}: WithStringClass<ComponentProps<typeof DialogContent>> & {
  size?: "md" | "lg" | "viewer";
  placement?: "center" | "top";
}) {
  const variant = size === "viewer" ? "viewer" : "card";
  return (
    <>
      <DialogBackdrop className="ui-dialog-backdrop" data-variant={variant} />
      <DialogContent
        {...props}
        className={cx(variant === "viewer" ? "ui-dialog" : "glass-overlay ui-dialog", className)}
        data-size={size}
        data-placement={placement}
      />
    </>
  );
}

export function GlassDialogTitle({
  className,
  ...props
}: WithStringClass<ComponentProps<typeof DialogTitle>>) {
  return <DialogTitle {...props} className={cx("ui-dialog-title", className)} />;
}

export function GlassDialogDescription({
  className,
  ...props
}: WithStringClass<ComponentProps<typeof DialogDescription>>) {
  return <DialogDescription {...props} className={cx("ui-dialog-description", className)} />;
}

/** Icon-only close button; `label` is its accessible name. */
export function GlassDialogClose({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <DialogClose className={cx("ui-dialog-close", className)} aria-label={label}>
      {children}
    </DialogClose>
  );
}
