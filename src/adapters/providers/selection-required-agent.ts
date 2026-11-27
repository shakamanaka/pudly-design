import { CodingAgentError } from '../../domain/agent-error.js';
import type { AgentStatus, CodingAgent, CodingAgentResponse, RunEvent } from '../../domain/types.js';

/**
 * Default agent used only when no provider registry resolves a run. It never
 * calls a model: every run must name a verified provider connection.
 */
export class ProviderSelectionRequiredAgent implements CodingAgent {
  // eslint-disable-next-line require-yield
  async *execute(): AsyncIterable<RunEvent | { type: 'response'; response: CodingAgentResponse }> {
    throw new CodingAgentError('provider.selection.required', 'Select a verified provider connection and model before starting a run.');
  }
  async cancel(): Promise<void> {}
  async getStatus(runId: string): Promise<AgentStatus> {
    return { runId, state: 'FAILED' };
  }
}
