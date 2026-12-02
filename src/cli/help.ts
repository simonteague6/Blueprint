import { commandHelpText, topLevelHelp } from '../generated/help.js';
import { findCommand } from './commands.js';

const LIFECYCLE = new Set(['serve', 'mcp', 'stop']);

/** Pulls the generated help for the longest command named in the leading words. */
export function helpText(words: readonly string[] = []): string {
  const definition = findCommand(words);
  const key =
    definition?.path.join(' ') ??
    (words.length === 1 && LIFECYCLE.has(words[0]!) ? words[0] : undefined);
  return key === undefined ? topLevelHelp : (commandHelpText[key] ?? topLevelHelp);
}

export { topLevelHelp };
