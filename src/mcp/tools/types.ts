import type { z } from 'zod';
import type { BackendClient, Envelope } from '../backend.js';

/** One MCP tool: its listing metadata, wire arguments, and backend call. */
export interface ToolDefinition {
  name: string;
  title: string;
  /** The approved per-tool description, one to two sentences. */
  description: string;
  /** Loose object: exact fields for tools/list, but unknown keys reach the handler. */
  inputSchema: z.ZodObject;
  /** True for the twelve reads; the writer keeps protocol defaults. */
  readOnly: boolean;
  run(args: Record<string, unknown>, backend: BackendClient): Promise<Envelope>;
}
