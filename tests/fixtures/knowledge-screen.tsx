import { render } from '@testing-library/react';
import type { KnowledgeClient } from '../../src/ui/knowledge/client.js';
import { KnowledgeScreen } from '../../src/ui/knowledge/KnowledgeScreen.js';
import { createTopicStore } from '../../src/ui/knowledge/topics.js';

export function renderKnowledgeScreen(client: KnowledgeClient) {
  const store = createTopicStore(client);
  return { store, ...render(<KnowledgeScreen store={store} />) };
}
