import { z } from 'zod';
import { policyDocument, preferLanguage, retrievePassages } from '../rag/retriever.js';
import { defineTool } from './tool.js';

/*
 * The shop's policies and help texts (backend/knowledge/), searched in either language and quoted in
 * the language of the answer. No customer data is involved, so signed-out visitors can use them too.
 */

const PASSAGES = 5;

export const searchPolicies = defineTool({
  name: 'search_policies',
  description:
    "Searches the shop's policies and help texts (delivery, cancellation, returns and refunds, warranty, payment, " +
    'privacy, account) and returns the best sections with their source. Answer only from what it returns.',
  status: 'ai.status.readingPolicies',
  input: z.object({
    keywords: z
      .array(z.string().min(1).max(80))
      .min(1)
      .max(16)
      .describe(
        'Words for the question in English AND German, with synonyms: "return", "Rückgabe", "refund", "Erstattung".',
      ),
  }),
  async run({ keywords }, ctx) {
    // Search twice as many as needed, then prefer the reply language and keep the top few.
    const found = await retrievePassages({ keywords, sourceTypes: ['POLICY'] }, PASSAGES * 2);
    const sections = (await preferLanguage(found, ctx.replyLang)).slice(0, PASSAGES).map((p) => ({
      // The source name lets the model cite the policy ("According to our returns policy ...").
      source: `policy:${p.sourceId}`,
      document: p.keywords,
      section: p.title,
      text: p.body,
    }));
    return sections.length
      ? { sections }
      : { sections, hint: 'Nothing in the shop policies matches. Say that you do not know; do not guess.' };
  },
});

export const getReturnPolicy = defineTool({
  name: 'get_return_policy',
  description: "The shop's whole policy on cancelling, returning and refunds.",
  status: 'ai.status.readingPolicies',
  input: z.object({}),
  async run(_input, ctx) {
    const sections = await policyDocument('returns', ctx.replyLang);
    return {
      source: 'policy:returns',
      document: sections[0]?.keywords,
      sections: sections.map((s) => ({ section: s.title, text: s.body })),
    };
  },
});
