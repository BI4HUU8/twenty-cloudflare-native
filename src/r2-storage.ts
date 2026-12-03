import type { Env } from "./types";

export const R2_STORAGE_DISABLED_MESSAGE =
  "R2-backed files, imports, exports, and backups are temporarily unavailable.";

export function hasR2Storage(
  env: Pick<Env, "R2_STORAGE_ENABLED" | "STORAGE">,
): env is Pick<Env, "R2_STORAGE_ENABLED" | "STORAGE"> & { STORAGE: R2Bucket } {
  return env.R2_STORAGE_ENABLED !== "false" && Boolean(env.STORAGE);
}

export function getR2Storage(env: Pick<Env, "R2_STORAGE_ENABLED" | "STORAGE">): R2Bucket {
  if (!hasR2Storage(env)) throw new Error(R2_STORAGE_DISABLED_MESSAGE);
  return env.STORAGE;
}
