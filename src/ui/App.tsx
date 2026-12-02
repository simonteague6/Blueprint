import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { CommitmentDrawerHost, useCommitmentDrawer } from './drawer/CommitmentDrawer.js';
import { HomeScreen } from './home/HomeScreen.js';
import { createHttpHomeClient } from './home/client.js';
import { GoalsScreen } from './goals/GoalsScreen.js';
import { createHttpGoalsClient } from './goals/client.js';
import { KnowledgeScreen } from './knowledge/KnowledgeScreen.js';
import { createHttpKnowledgeClient } from './knowledge/client.js';
import { createTopicStore } from './knowledge/topics.js';
import { ResourcesScreen } from './resources/ResourcesScreen.js';
import { createHttpResourcesClient } from './resources/client.js';
import { RoadmapScreen } from './roadmap/RoadmapScreen.js';

type Route = 'home' | 'roadmap' | 'resources' | 'knowledge' | 'goals';

const ROUTES: ReadonlyArray<{ id: Route; label: string; path: string }> = [
  { id: 'home', label: 'Home', path: '/' },
  { id: 'roadmap', label: 'Roadmap', path: '/roadmap' },
  { id: 'resources', label: 'Resources', path: '/resources' },
  { id: 'knowledge', label: 'Knowledge', path: '/knowledge' },
  { id: 'goals', label: 'Goals', path: '/goals' },
];

function currentRoute(): Route {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  return ROUTES.find((route) => route.path === path)?.id ?? 'home';
}

export function App() {
  return (
    <CommitmentDrawerHost>
      <AppShell />
    </CommitmentDrawerHost>
  );
}

function AppShell() {
  const store = useMemo(() => createTopicStore(createHttpKnowledgeClient()), []);
  const goalsClient = useMemo(() => createHttpGoalsClient(), []);
  const resourcesClient = useMemo(() => createHttpResourcesClient(), []);
  const homeClient = useMemo(() => createHttpHomeClient(), []);
  const drawer = useCommitmentDrawer();
  const [route, setRoute] = useState<Route>(currentRoute);
  const view = ROUTES.find((candidate) => candidate.id === route) ?? ROUTES[0];

  useEffect(() => {
    const syncRoute = () => setRoute(currentRoute());
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
  }, []);

  useEffect(() => {
    document.title = `${view.label} · Blueprint`;
  }, [view.label]);

  function navigate(event: MouseEvent<HTMLAnchorElement>, next: Route) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    window.history.pushState({}, '', ROUTES.find((candidate) => candidate.id === next)?.path);
    setRoute(next);
  }

  return (
    <div className="app" data-view={route}>
      <nav className="tabs" aria-label="Main">
        {ROUTES.map((candidate) => (
          <a
            key={candidate.id}
            className="tab"
            href={candidate.path}
            aria-current={route === candidate.id ? 'page' : undefined}
            onClick={(event) => navigate(event, candidate.id)}
          >
            {candidate.label}
          </a>
        ))}
      </nav>

      <main className="view">
        {route === 'knowledge' ? (
          <KnowledgeScreen store={store} />
        ) : route === 'goals' ? (
          <GoalsScreen
            client={goalsClient}
            onSelectCommitment={(commitment) => drawer.open(commitment.id)}
            onNewCommitment={(goal) => drawer.openCreate([goal.id])}
          />
        ) : route === 'resources' ? (
          <ResourcesScreen
            client={resourcesClient}
            onSelectCommitment={(commitmentId) => drawer.open(commitmentId)}
          />
        ) : route === 'home' ? (
          <HomeScreen client={homeClient} dataVersion={drawer.dataVersion} />
        ) : (
          <RoadmapScreen dataVersion={drawer.dataVersion} />
        )}
      </main>
    </div>
  );
}
