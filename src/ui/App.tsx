import { useEffect, useMemo, useState } from 'react';
import { StatusSchema, type Status } from '../shared/status.js';
import { KnowledgeScreen } from './knowledge/KnowledgeScreen.js';
import { createHttpKnowledgeClient } from './knowledge/client.js';
import { createTopicStore } from './knowledge/topics.js';

const version =
  document.querySelector('meta[name="blueprint-version"]')?.getAttribute('content') ?? 'unknown';

export function App() {
  const store = useMemo(() => createTopicStore(createHttpKnowledgeClient()), []);
  const onKnowledge = location.pathname === '/knowledge';

  return (
    <div className="app">
      <header className="top">
        <span className="mark">Blueprint</span>
        <nav className="tabs" aria-label="Main">
          <a className="tab" href="/" aria-current={onKnowledge ? undefined : 'page'}>
            Home
          </a>
          <a className="tab" href="/knowledge" aria-current={onKnowledge ? 'page' : undefined}>
            Knowledge
          </a>
        </nav>
      </header>

      <main className="view">{onKnowledge ? <KnowledgeScreen store={store} /> : <Home />}</main>
    </div>
  );
}

function Home() {
  const [status, setStatus] = useState<Status>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    fetch('/api/status')
      .then((response) => response.json())
      .then((data) => setStatus(StatusSchema.parse(data)))
      .catch((cause: unknown) => setError(String(cause)));
  }, []);

  return (
    <section className="home" aria-label="Home">
      <h1>Home</h1>
      <p>Version {version}</p>
      {status ? <p>Data directory: {status.dataDir}</p> : null}
      {error ? <p role="alert">Could not read status: {error}</p> : null}
    </section>
  );
}
