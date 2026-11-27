/** Largest prompt kept as a sidecar file; larger prompts keep only their hash and size. */
export const MAX_PROMPT_ARTIFACT_BYTES = 1024 * 1024;

/** Stores large per-attempt artifacts outside the run record. Implementations prune them with their run. */
export interface RunArtifactStore {
  /** Persists the exact prompt bytes. Throws when the artifact cannot be kept. */
  savePrompt(runId: string, attemptIndex: number, text: string): Promise<void>;
  /** Returns the stored prompt, or null when it was never retained or has been pruned. */
  loadPrompt(runId: string, attemptIndex: number): Promise<string | null>;
}
