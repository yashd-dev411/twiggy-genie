import { useSyncExternalStore } from "react";
import { runtime } from "@/core/runtime";

export function useRuntime() {
  return useSyncExternalStore(runtime.subscribe, runtime.getSnapshot, runtime.getSnapshot);
}

export { runtime };
