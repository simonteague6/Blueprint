#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { SqliteLoadError } from './db/load.js';
import { DEFAULT_PORT, runServer } from './server/run.js';
import { version } from './version.js';

const HELP = `Blueprint ${version}

Usage: blueprint <command> [options]

Commands:
  serve                 Start Blueprint and print its URL
  __serve               Run the backend in the foreground (internal)

Options:
  --data-dir <path>     Store the dataset in this directory instead of the OS default
  --port <number>       Listen on this loopback port (default ${DEFAULT_PORT})
  -h, --help            Show this help
  -v, --version         Print the package version
`;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      'data-dir': { type: 'string' },
      port: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });

  if (values.version) {
    console.log(version);
    return;
  }

  const command = positionals[0];
  if (!command || values.help || command === 'help') {
    console.log(HELP);
    return;
  }

  if (command === 'serve' || command === '__serve') {
    const port = values.port === undefined ? undefined : Number(values.port);
    if (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65535)) {
      throw new Error(`--port must be an integer between 0 and 65535, got "${values.port}"`);
    }
    await runServer({ dataDir: values['data-dir'], port });
    return;
  }

  console.error(`Unknown command "${command}".\n\n${HELP}`);
  process.exitCode = 1;
}

main().catch((error: unknown) => {
  if (error instanceof SqliteLoadError) {
    console.error(error.message);
  } else {
    console.error(`Blueprint failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  process.exitCode = 1;
});
