// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import type { ResourceItem } from '../src/operations/types.js';
import { ResourcesScreen } from '../src/ui/resources/ResourcesScreen.js';
import { createFakeResourcesClient } from './fixtures/resources-client.js';

afterEach(cleanup);

const databaseCourse: ResourceItem = {
  id: 'resource_1',
  title: 'Database course',
  url: 'https://example.com/databases',
  note: 'Recommended in chat.',
  saved_date: '2026-03-04',
  latest_evaluation: {
    review_date: '2026-03-02',
    verdict: 'A good fit for the backend goal.',
    prerequisites: 'Basic SQL knowledge.',
    overlap: 'Some familiar SQL concepts.',
    cost_time: 'Free. About eight hours.',
    inspected: [{ label: 'Course syllabus', url: 'https://example.com/databases/syllabus' }],
    not_inspected: 'Exercises were not reviewed.',
    revisit: 'After the SQL refresher.',
  },
  commitments: [{ id: 'commitment_1', title: 'Study databases', state: 'active', role: 'main' }],
};

const systemsReading: ResourceItem = {
  id: 'resource_2',
  title: 'Systems reading list',
  url: 'docs.python.org/library',
  note: null,
  saved_date: '2026-02-14',
  latest_evaluation: null,
  commitments: [{ id: 'commitment_2', title: 'Read SICP', state: 'planned', role: 'supporting' }],
};

describe('resources screen', () => {
  it('lists every resource with its domain, saved date, and evaluation state', async () => {
    const client = createFakeResourcesClient([databaseCourse, systemsReading]);
    render(<ResourcesScreen client={client} />);

    const heading = await screen.findByRole('heading', { level: 1, name: /^Resources/ });
    expect(heading.textContent).toContain('2');

    expect(screen.getByRole('button', { name: /Database course/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Systems reading list/ })).toBeTruthy();
    expect(screen.getByText('example.com')).toBeTruthy();
    expect(screen.getByText('docs.python.org')).toBeTruthy();
    expect(screen.getAllByText(/Mar 4, 2026/)).toHaveLength(2);
    expect(screen.getByText('Feb 14, 2026')).toBeTruthy();
    expect(screen.getByText('Evaluated')).toBeTruthy();
    expect(screen.getByText('Not evaluated')).toBeTruthy();
  });

  it('shows the note, outgoing link, commitments, and evaluation of the selected resource', async () => {
    const client = createFakeResourcesClient([databaseCourse, systemsReading]);
    render(<ResourcesScreen client={client} />);

    await screen.findByRole('button', { name: /Database course/ });
    const detail = screen.getByRole('article', { name: 'Database course' });

    expect(within(detail).getByRole('heading', { level: 2, name: 'Database course' })).toBeTruthy();
    const link = within(detail).getByRole('link', { name: 'https://example.com/databases' });
    expect(link.getAttribute('href')).toBe('https://example.com/databases');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(within(detail).getByText('Recommended in chat.')).toBeTruthy();
    expect(within(detail).getByText('Saved Mar 4, 2026')).toBeTruthy();

    expect(within(detail).getByText('Study databases')).toBeTruthy();
    expect(within(detail).getByText('Main')).toBeTruthy();
    expect(within(detail).getByText('Active')).toBeTruthy();

    expect(within(detail).getByText('Reviewed Mar 2, 2026')).toBeTruthy();
    expect(within(detail).getByText('Verdict')).toBeTruthy();
    expect(within(detail).getByText('A good fit for the backend goal.')).toBeTruthy();
    expect(within(detail).getByText('Prerequisites')).toBeTruthy();
    expect(within(detail).getByText('Basic SQL knowledge.')).toBeTruthy();
    expect(within(detail).getByText('Overlap')).toBeTruthy();
    expect(within(detail).getByText('Cost/time')).toBeTruthy();
    expect(within(detail).getByText('Inspected')).toBeTruthy();
    const inspected = within(detail).getByRole('link', { name: 'Course syllabus' });
    expect(inspected.getAttribute('href')).toBe('https://example.com/databases/syllabus');
    expect(within(detail).getByText('Not inspected')).toBeTruthy();
    expect(within(detail).getByText('Exercises were not reviewed.')).toBeTruthy();
    expect(within(detail).getByText('Revisit')).toBeTruthy();
    expect(within(detail).getByText('After the SQL refresher.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Systems reading list/ }));

    const nextDetail = screen.getByRole('article', { name: 'Systems reading list' });
    expect(
      within(nextDetail).getByRole('heading', { level: 2, name: 'Systems reading list' }),
    ).toBeTruthy();
    expect(within(nextDetail).getByText('Not evaluated')).toBeTruthy();
    expect(within(nextDetail).queryByText('Verdict')).toBeNull();
    expect(within(nextDetail).getByText('Read SICP')).toBeTruthy();
    expect(within(nextDetail).getByText('Supporting')).toBeTruthy();
    expect(within(nextDetail).getByText('Planned')).toBeTruthy();
  });

  it('opens a scheme-less stored URL with https while keeping the stored value', async () => {
    const client = createFakeResourcesClient([systemsReading]);
    render(<ResourcesScreen client={client} />);

    await screen.findByRole('button', { name: /Systems reading list/ });
    const detail = screen.getByRole('article', { name: 'Systems reading list' });
    const link = within(detail).getByRole('link', { name: 'docs.python.org/library' });

    expect(link.getAttribute('href')).toBe('https://docs.python.org/library');
    expect(client.resources[0]?.url).toBe('docs.python.org/library');
  });

  it('shows one quiet line when the dataset has no resources', async () => {
    const client = createFakeResourcesClient([]);
    render(<ResourcesScreen client={client} />);

    expect(await screen.findByText('No resources saved yet.')).toBeTruthy();
    expect(screen.getAllByText('No resources saved yet.')).toHaveLength(1);
    const heading = screen.getByRole('heading', { level: 1, name: /^Resources/ });
    expect(heading.textContent).toContain('0');
    expect(screen.queryByRole('group', { name: 'Saved resources' })).toBeNull();
  });
});
