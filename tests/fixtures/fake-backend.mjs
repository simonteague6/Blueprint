/**
 * A stand-in Blueprint backend that looks real to the lifecycle helper: it owns
 * the data directory's backend.json and serves GET /api/status. Used to put a
 * genuine HTTP process boundary between the CLI or adapter and a version-skewed
 * or stalled server.
 *
 * Usage: node fake-backend.mjs <dataDir> <version> [stall|restoreErrorCode]
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

const [dataDir, version, mode] = process.argv.slice(2);
const restoreErrorCode = mode && mode !== 'stall' ? mode : undefined;
const resolved = path.resolve(dataDir);
const recordPath = path.join(resolved, 'backend.json');
const instance = randomUUID();
const startedAt = new Date().toISOString();

mkdirSync(resolved, { recursive: true });

const server = createServer((request, response) => {
  if (request.url === '/api/status') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        version,
        dataDir: resolved,
        dbPath: path.join(resolved, 'blueprint.db'),
        host: '127.0.0.1',
        instance,
        pid: process.pid,
        startedAt,
      }),
    );
    return;
  }
  if (request.url === '/api/restore' && restoreErrorCode) {
    response.writeHead(409, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        error: { code: restoreErrorCode, message: 'The fake backend refused this restore.' },
      }),
    );
    return;
  }
  if (mode === 'stall') {
    // The backend owns the data dir but stops answering mid-command.
    return;
  }
  response.writeHead(404, { 'content-type': 'application/json' });
  response.end('{"error":"Not found"}');
});

server.listen(0, '127.0.0.1', () => {
  const { port } = server.address();
  writeFileSync(
    recordPath,
    JSON.stringify({
      instance,
      pid: process.pid,
      port,
      startedAt,
      version,
      dataDir: resolved,
      detached: false,
    }) + '\n',
  );
  console.log(`http://127.0.0.1:${port}`);
});

function shutdown() {
  rmSync(recordPath, { force: true });
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1_000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
