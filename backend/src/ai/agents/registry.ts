import type { AgentSpec } from './agent.js';
import { cartAssistant } from './cart-assistant.js';
import { orderSupport } from './order-support.js';
import { policyFaq } from './policy-faq.js';
import { productQa } from './product-qa.js';
import { shoppingAssistant } from './shopping-assistant.js';

/** The specialists the router can hand a message to. Add new agents here. */
export interface AgentRegistry {
  readonly agents: readonly AgentSpec[];
  get(id: string): AgentSpec | undefined;
}

/** Where a message goes when its specialist cannot run (no product page open). */
export const DEFAULT_AGENT = 'shopping-assistant';

export function createAgentRegistry(options: { model: string }): AgentRegistry {
  const agents: AgentSpec[] = [
    shoppingAssistant(options.model),
    productQa(options.model),
    cartAssistant(options.model),
    orderSupport(options.model),
    policyFaq(options.model),
  ];
  const byId = new Map(agents.map((a) => [a.id, a]));
  return { agents, get: (id) => byId.get(id) };
}
