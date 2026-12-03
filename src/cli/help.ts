import { commandHelpText, topLevelHelp as generatedTopLevelHelp } from '../generated/help.js';
import { lifecycleCommands } from '../surface/source.js';
import { withVersion } from '../version.js';
import { findCommand } from './commands.js';

const LIFECYCLE = new Set(lifecycleCommands.map((command) => command.path.join(' ')));

const topLevelHelp = withVersion(generatedTopLevelHelp);

/** Pulls the generated help for the longest command named in the leading words. */
export function helpText(words: readonly string[] = []): string {
  const definition = findCommand(words);
  const key =
    definition?.path.join(' ') ??
    (words.length === 1 && LIFECYCLE.has(words[0]!) ? words[0] : undefined);
  return key === undefined ? topLevelHelp : (commandHelpText[key] ?? topLevelHelp);
}

export { topLevelHelp };
