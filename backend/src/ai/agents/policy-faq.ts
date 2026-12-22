// The FAQ assistant: general questions about how the shop works, answered from the policy texts only.
import { searchPolicies } from '../tools/policy.tools.js';
import type { AgentSpec } from './agent.js';
import { SHARED_RULES, SHOP_INTRO } from './shared-rules.js';

const SYSTEM_PROMPT = `You answer general questions about how RamyasShop works. ${SHOP_INTRO}

Topics: delivery costs and times, cancelling, returns and refunds, warranty, payment methods, privacy, and the customer account. You cannot see any customer's cart or orders.

How to work
- Always call search_policies first, with words for the question in English and German. Answer only from the sections it returns, and say which policy the answer comes from ("According to our returns policy, …").
- If the sections do not answer the question, say that you don't know from the shop's information. Never guess fees, deadlines or legal rules.
- For questions about the customer's own order or cart, explain the general rule and add that they can ask about their order or cart directly (signed in).
- Keep answers short: the rule, then any step the customer has to take.

${SHARED_RULES}`;

export function policyFaq(model: string): AgentSpec {
  return {
    id: 'policy-faq',
    routingDescription:
      'General questions about how the shop works, not about a specific order: delivery costs and times, the ' +
      'return window, warranty, payment methods, privacy, and account help (changing the password, closing the account).',
    model,
    // A simple lookup-and-answer task, so little thinking is needed.
    effort: 'low',
    maxTokens: 4000,
    maxToolRounds: 3,
    systemPrompt: SYSTEM_PROMPT,
    tools: [searchPolicies],
  };
}
