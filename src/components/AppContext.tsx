import { createContext, type ReactNode, useContext, useRef, useSyncExternalStore } from "react";

import type { AppState } from "@/lib/app-store";
import type { ArchiveController } from "@/lib/controller";

const ControllerContext = createContext<ArchiveController | null>(null);

export function ControllerProvider({
  controller,
  children,
}: {
  controller: ArchiveController;
  children: ReactNode;
}) {
  return <ControllerContext.Provider value={controller}>{children}</ControllerContext.Provider>;
}

export function useController(): ArchiveController {
  const controller = useContext(ControllerContext);
  if (!controller) throw new Error("ControllerProvider is missing");
  return controller;
}

export function useAppState(): AppState {
  const controller = useController();
  return useSyncExternalStore(
    controller.store.subscribe,
    controller.store.getSnapshot,
    controller.store.getSnapshot,
  );
}

/**
 * Subscribe to a slice of AppState so unrelated updates (toasts, selection,
 * sync progress) do not re-render components that do not read them.
 */
export function useAppSelector<T>(
  selector: (state: AppState) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const controller = useController();
  const cacheRef = useRef<{ has: boolean; value: T }>({ has: false, value: undefined as T });
  const getSnapshot = () => {
    const next = selector(controller.store.getSnapshot());
    if (cacheRef.current.has && isEqual(cacheRef.current.value, next)) {
      return cacheRef.current.value;
    }
    cacheRef.current = { has: true, value: next };
    return next;
  };
  return useSyncExternalStore(controller.store.subscribe, getSnapshot, getSnapshot);
}
