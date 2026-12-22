# Shop knowledge for the AI assistant

Policies and help texts the assistant answers from (`search_policies`, `get_return_policy`). One file per
topic, in `en/` and `de/`, with the same files and the same `## ` sections in both languages (a test checks
this). Each `## ` section is one searchable chunk, so keep a section about one thing.

Placeholders are filled from the code, so amounts never disagree with the cart and checkout:
`{{freeShippingFrom}}`, `{{shippingFee}}`, `{{maxPerItem}}`. `<!-- comments -->` are not indexed.

Changes take effect when the backend restarts (the index is rebuilt at startup).
