import { useEffect, useState } from 'react';
import { StatusSchema, type Status } from '../shared/status.js';

const version =
  document.querySelector('meta[name="blueprint-version"]')?.getAttribute('content') ?? 'unknown';

export function App() {
  const [status, setStatus] = useState<Status>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    fetch('/api/status')
      .then((response) => response.json())
      .then((data) => setStatus(StatusSchema.parse(data)))
      .catch((cause: unknown) => setError(String(cause)));
  }, []);

  return (
    <main>
      <h1>Blueprint</h1>
      <p>Version {version}</p>
      {status ? <p>Data directory: {status.dataDir}</p> : null}
      {error ? <p role="alert">Could not read status: {error}</p> : null}
    </main>
  );
}
