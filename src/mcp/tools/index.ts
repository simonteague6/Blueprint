import { generatedTools } from '../../generated/mcp-tools.js';
import type { ToolDefinition } from './types.js';

export type { ToolDefinition } from './types.js';

/** Every tool in listing order, generated from the one surface source. */
export const tools: readonly ToolDefinition[] = generatedTools;
