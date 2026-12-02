import { collectionTools } from './collections.js';
import { knowledgeTools } from './knowledge.js';
import { orientationTools } from './orientation.js';
import type { ToolDefinition } from './types.js';
import { writerTools } from './writer.js';

export type { ToolDefinition } from './types.js';

/** Every tool in listing order: orientation, collections, knowledge, then the writer. */
export const tools: readonly ToolDefinition[] = [
  ...orientationTools,
  ...collectionTools,
  ...knowledgeTools,
  ...writerTools,
];
