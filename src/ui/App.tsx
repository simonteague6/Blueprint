import { useCallback, useEffect, useMemo, useState } from 'react';
import type { GoalItem } from '../operations/types.js';
import { StatusSchema, type Status } from '../shared/status.js';
import { CommitmentsScreen } from './commitments/CommitmentsScreen.js';
import { createHttpCommitmentsClient } from './commitments/client.js';
import { GoalsScreen } from './goals/GoalsScreen.js';
import { createHttpGoalsClient } from './goals/client.js';
import { KnowledgeScreen } from './knowledge/KnowledgeScreen.js';
import { createHttpKnowledgeClient } from './knowledge/client.js';
import { createTopicStore } from './knowledge/topics.js';
import { PeriodsScreen } from './periods/PeriodsScreen.js';
import { createHttpPeriodsClient } from './periods/client.js';
import { ResourcesScreen } from './resources/ResourcesScreen.js';
import { createHttpResourcesClient } from './resources/client.js';

const version =
  document.querySelector('meta[name="blueprint-version"]')?.getAttribute('content') ?? 'unknown';

type Route = 'home' | 'knowledge' | 'goals' | 'resources' | 'commitments' | 'periods';

function currentRoute(): Route {
  if (location.pathname === '/knowledge') return 'knowledge';
  if (location.pathname === '/goals') return 'goals';
  if (location.pathname === '/resources') return 'resources';
  if (location.pathname === '/commitments') return 'commitments';
  if (location.pathname === '/periods') return 'periods';
  return 'home';
}

export function App() {
  const store = useMemo(() => createTopicStore(createHttpKnowledgeClient()), []);
  const goalsClient = useMemo(() => createHttpGoalsClient(), []);
  const resourcesClient = useMemo(() => createHttpResourcesClient(), []);
  const commitmentsClient = useMemo(() => createHttpCommitmentsClient(), []);
  const periodsClient = useMemo(() => createHttpPeriodsClient(), []);
  const [route, setRoute] = useState<Route>(currentRoute);
  const [newCommitmentGoalId, setNewCommitmentGoalId] = useState<string>();

  useEffect(() => {
    const syncRoute = () => setRoute(currentRoute());
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
  }, []);

  /** Moves to another screen without reloading, so a cross-screen selection survives. */
  function navigate(next: Route) {
    window.history.pushState({}, '', `/${next === 'home' ? '' : next}`);
    setRoute(next);
  }

  function newCommitmentForGoal(goal: GoalItem) {
    setNewCommitmentGoalId(goal.id);
    navigate('commitments');
  }

  const clearNewCommitmentGoal = useCallback(() => setNewCommitmentGoalId(undefined), []);

  return (
    <div className="app">
      <header className="top">
        <span className="mark">Blueprint</span>
        <nav className="tabs" aria-label="Main">
          <a className="tab" href="/" aria-current={route === 'home' ? 'page' : undefined}>
            Home
          </a>
          <a
            className="tab"
            href="/knowledge"
            aria-current={route === 'knowledge' ? 'page' : undefined}
          >
            Knowledge
          </a>
          <a className="tab" href="/goals" aria-current={route === 'goals' ? 'page' : undefined}>
            Goals
          </a>
          <a
            className="tab"
            href="/resources"
            aria-current={route === 'resources' ? 'page' : undefined}
          >
            Resources
          </a>
          <a
            className="tab"
            href="/commitments"
            aria-current={route === 'commitments' ? 'page' : undefined}
          >
            Commitments
          </a>
          <a
            className="tab"
            href="/periods"
            aria-current={route === 'periods' ? 'page' : undefined}
          >
            Periods
          </a>
        </nav>
      </header>

      <main className="view">
        {route === 'knowledge' ? (
          <KnowledgeScreen store={store} />
        ) : route === 'goals' ? (
          <GoalsScreen client={goalsClient} onNewCommitment={newCommitmentForGoal} />
        ) : route === 'resources' ? (
          <ResourcesScreen client={resourcesClient} />
        ) : route === 'commitments' ? (
          <CommitmentsScreen
            client={commitmentsClient}
            initialGoalId={newCommitmentGoalId}
            onInitialGoalConsumed={clearNewCommitmentGoal}
          />
        ) : route === 'periods' ? (
          <PeriodsScreen client={periodsClient} />
        ) : (
          <Home />
        )}
      </main>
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
