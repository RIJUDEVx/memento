import {
  Menu,
  MenuContent,
  MenuContextTrigger,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import type { ComponentProps } from "react";

import { cx } from "./cx";

/**
 * Glass menus on UI SDK's Menu: a trigger opens a list of actions, with
 * arrow-key navigation, typeahead and dismissal handled by UI SDK. Styles live
 * in ui-menus.css, keyed off `data-slot` and `data-highlighted`. Popups render
 * in place in the top layer, inside Relic's shadow root.
 */

/** The root holds state only, so it needs no wrapper. */
export const GlassMenu = Menu;

type ContextTriggerProps = ComponentProps<typeof MenuContextTrigger>;
export function GlassContextTrigger({
  className,
  ...props
}: Omit<ContextTriggerProps, "className"> & { className?: string }) {
  return <MenuContextTrigger {...props} className={cx("ui-context-trigger", className)} />;
}

type TriggerPartProps = ComponentProps<typeof MenuTrigger>;
export function GlassMenuTrigger({
  className,
  ...props
}: Omit<TriggerPartProps, "className"> & { className?: string }) {
  return <MenuTrigger {...props} className={cx("ui-menu-trigger", className)} />;
}

type ContentPartProps = ComponentProps<typeof MenuContent>;
/** The glass popup. `side` defaults to bottom and `align` to start, as UI SDK does. */
export function GlassMenuContent({
  className,
  ...props
}: Omit<ContentPartProps, "className"> & { className?: string }) {
  return <MenuContent {...props} className={cx("glass-overlay ui-menu", className)} />;
}

type ItemPartProps = ComponentProps<typeof MenuItem>;
/** An action or a link (`render={<a href="..." />}`). Highlighted by keyboard or pointer. */
export function GlassMenuItem({
  className,
  ...props
}: Omit<ItemPartProps, "className"> & { className?: string }) {
  return <MenuItem {...props} className={cx("ui-menu-item", className)} />;
}

export function GlassMenuSeparator({ className }: { className?: string }) {
  return <MenuSeparator className={cx("ui-menu-sep", className)} />;
}

export function GlassMenuGroup({
  className,
  ...props
}: Omit<ComponentProps<typeof MenuGroup>, "className"> & { className?: string }) {
  return <MenuGroup {...props} className={cx("ui-menu-group", className)} />;
}

export function GlassMenuLabel({
  className,
  ...props
}: Omit<ComponentProps<typeof MenuGroupLabel>, "className"> & { className?: string }) {
  return <MenuGroupLabel {...props} className={cx("ui-menu-label", className)} />;
}
