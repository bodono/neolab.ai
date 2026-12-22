import type { CompiledContent } from "@neolab/content-schema";
import { addBaselineModelsForTest, type GameState } from "@neolab/sim";

/**
 * Opt-in post-training fixture for cross-package integration tests. It lives
 * apart from the scenario builders because they read content from disk, which
 * browser component tests cannot do.
 */
export function withBaselineModels(
  state: Readonly<GameState>,
  content: CompiledContent,
): GameState {
  return addBaselineModelsForTest(state, content);
}
