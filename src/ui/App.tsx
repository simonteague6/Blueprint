import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import {
  BookMarked,
  CalendarDays,
  House,
  Map,
  Network,
  Target,
  type LucideIcon,
} from 'lucide-react';
import { localToday } from '../shared/today.js';
import { formatShortDate } from './periods/dates.js';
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

const ROUTES: ReadonlyArray<{ id: Route; label: string; path: string; icon: LucideIcon }> = [
  { id: 'home', label: 'Home', path: '/', icon: House },
  { id: 'roadmap', label: 'Roadmap', path: '/roadmap', icon: Map },
  { id: 'resources', label: 'Resources', path: '/resources', icon: BookMarked },
  { id: 'knowledge', label: 'Knowledge', path: '/knowledge', icon: Network },
  { id: 'goals', label: 'Goals', path: '/goals', icon: Target },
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
  const today = localToday();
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
      <div className="masthead">
        <div className="masthead-inner">
          <span className="wordmark">
            <svg
              viewBox="0 0 32 32"
              width="32"
              height="32"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M16 2 30 9.5 16 17 2 9.5Z" fill="var(--pill-bg)" />
              <path d="M8 13 2 16 16 23.5 30 16 24 13M8 19.5 2 22.5 16 30 30 22.5 24 19.5M9 6l14 7M23 6 9 13" />
            </svg>
            Blueprint
          </span>
          <nav className="tabs" aria-label="Main">
            {ROUTES.map((candidate) => (
              <a
                key={candidate.id}
                className="tab"
                href={candidate.path}
                aria-current={route === candidate.id ? 'page' : undefined}
                onClick={(event) => navigate(event, candidate.id)}
              >
                <candidate.icon size={17} aria-hidden="true" />
                {candidate.label}
              </a>
            ))}
          </nav>
          <time className="today-date" dateTime={today}>
            <CalendarDays size={16} aria-hidden="true" />
            {formatShortDate(today)}
          </time>
        </div>
      </div>

      <main className="view">
        {route === 'knowledge' ? (
          <KnowledgeScreen store={store} onSelectCommitment={drawer.open} />
        ) : route === 'goals' ? (
          <GoalsScreen
            client={goalsClient}
            dataVersion={drawer.dataVersion}
            onSelectCommitment={(commitment) => drawer.open(commitment.id)}
            onNewCommitment={(goal) => drawer.openCreate([goal.id])}
          />
        ) : route === 'resources' ? (
          <ResourcesScreen
            client={resourcesClient}
            dataVersion={drawer.dataVersion}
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
