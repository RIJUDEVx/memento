import { createContext, type ReactNode, useContext, useSyncExternalStore } from "react";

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
