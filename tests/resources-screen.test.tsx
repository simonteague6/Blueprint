// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { ResourceItem } from '../src/operations/types.js';
import { ResourcesScreen } from '../src/ui/resources/ResourcesScreen.js';
import { createFakeResourcesClient } from './fixtures/resources-client.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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

function fillResourceForm(values: { title?: string; url?: string; note?: string }) {
  if (values.title !== undefined) {
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: values.title } });
  }
  if (values.url !== undefined) {
    fireEvent.change(screen.getByLabelText('URL'), { target: { value: values.url } });
  }
  if (values.note !== undefined) {
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: values.note } });
  }
}

function addResource(values: { title?: string; url?: string; note?: string }) {
  fireEvent.click(screen.getByRole('button', { name: 'Add resource' }));
  fillResourceForm(values);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
}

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

  it('adds resources with a title, a URL, or both, and keeps them after a reload', async () => {
    const client = createFakeResourcesClient([]);
    const view = render(<ResourcesScreen client={client} />);
    await screen.findByText('No resources saved yet.');

    addResource({ title: 'Designing Data-Intensive Applications' });
    expect(
      await screen.findByRole('button', { name: /Designing Data-Intensive Applications/ }),
    ).toBeTruthy();

    addResource({ url: 'https://example.com/rust-book' });
    expect(await screen.findByRole('button', { name: /example\.com/ })).toBeTruthy();

    addResource({
      title: 'SICP lectures',
      url: 'https://example.com/sicp',
      note: 'Watch before autumn.',
    });
    expect(await screen.findByRole('button', { name: /SICP lectures/ })).toBeTruthy();

    expect(client.resources).toHaveLength(3);
    expect(client.resources[0]).toMatchObject({
      title: 'Designing Data-Intensive Applications',
      url: null,
      note: null,
    });
    expect(client.resources[1]).toMatchObject({
      title: null,
      url: 'https://example.com/rust-book',
      note: null,
    });
    expect(client.resources[2]).toMatchObject({
      title: 'SICP lectures',
      url: 'https://example.com/sicp',
      note: 'Watch before autumn.',
    });

    view.unmount();
    render(<ResourcesScreen client={client} />);

    expect(
      await screen.findByRole('button', { name: /Designing Data-Intensive Applications/ }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /rust-book/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /SICP lectures/ })).toBeTruthy();
  });

  it('edits the selected resource with the same form and keeps the change after a reload', async () => {
    const client = createFakeResourcesClient([databaseCourse, systemsReading]);
    const view = render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Database course/ });

    fireEvent.click(screen.getByRole('button', { name: 'Edit resource' }));
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Database course');
    expect((screen.getByLabelText('URL') as HTMLInputElement).value).toBe(
      'https://example.com/databases',
    );
    expect((screen.getByLabelText('Note') as HTMLInputElement).value).toBe('Recommended in chat.');

    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Database systems course' },
    });
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Updated note.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Database systems course' }),
    ).toBeTruthy();
    const detail = screen.getByRole('article', { name: 'Database systems course' });
    expect(within(detail).getByText('Updated note.')).toBeTruthy();
    expect(within(detail).getByText('Saved Mar 4, 2026')).toBeTruthy();
    expect(within(detail).getByText('Reviewed Mar 2, 2026')).toBeTruthy();
    expect(client.resources[0]).toMatchObject({
      id: 'resource_1',
      title: 'Database systems course',
      url: 'https://example.com/databases',
      note: 'Updated note.',
      saved_date: '2026-03-04',
    });

    view.unmount();
    render(<ResourcesScreen client={client} />);

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Database systems course' }),
    ).toBeTruthy();
    expect(screen.getByText('Updated note.')).toBeTruthy();
  });

  it('refuses a save with neither title nor URL and keeps the form open', async () => {
    const client = createFakeResourcesClient([]);
    render(<ResourcesScreen client={client} />);
    await screen.findByText('No resources saved yet.');

    fireEvent.click(screen.getByRole('button', { name: 'Add resource' }));
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Only a note.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('A resource needs a title or a URL.');
    expect((screen.getByLabelText('Note') as HTMLInputElement).value).toBe('Only a note.');
    expect(client.resources).toHaveLength(0);
  });

  it('shows counters only near each field limit and enforces the backend bounds', async () => {
    const client = createFakeResourcesClient([]);
    render(<ResourcesScreen client={client} />);
    await screen.findByText('No resources saved yet.');
    fireEvent.click(screen.getByRole('button', { name: 'Add resource' }));

    const title = screen.getByLabelText('Title');
    const url = screen.getByLabelText('URL');
    const note = screen.getByLabelText('Note');
    expect(title.getAttribute('maxlength')).toBe('200');
    expect(url.getAttribute('maxlength')).toBe('2048');
    expect(note.getAttribute('maxlength')).toBe('280');

    fireEvent.change(title, { target: { value: 'x'.repeat(179) } });
    expect(screen.queryByText('179/200')).toBeNull();
    fireEvent.change(title, { target: { value: 'x'.repeat(180) } });
    expect(screen.getByText('180/200')).toBeTruthy();

    fireEvent.change(url, { target: { value: 'u'.repeat(2027) } });
    expect(screen.queryByText('2027/2048')).toBeNull();
    fireEvent.change(url, { target: { value: 'u'.repeat(2028) } });
    expect(screen.getByText('2028/2048')).toBeTruthy();

    fireEvent.change(note, { target: { value: 'n'.repeat(259) } });
    expect(screen.queryByText('259/280')).toBeNull();
    fireEvent.change(note, { target: { value: 'n'.repeat(260) } });
    expect(screen.getByText('260/280')).toBeTruthy();
  });

  it('surfaces a refused edit and rereads the resource before the retry', async () => {
    const client = createFakeResourcesClient([databaseCourse]);
    render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Database course/ });

    client.refuseNextWrite({
      code: 'STALE_READ',
      message: 'This resource changed since you read it. Read it again before retrying.',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Edit resource' }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Stale edit' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('This resource changed since you read it.');
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Stale edit');
    expect(client.resources[0]?.title).toBe('Database course');
    expect(client.calls.filter((call) => call.method === 'getResource')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Stale edit' })).toBeTruthy();
    expect(client.resources[0]?.title).toBe('Stale edit');
    expect(client.calls.filter((call) => call.method === 'getResource')).toHaveLength(3);
  });

  it('deletes behind a confirm that names the evaluation and the commitments’ other links', async () => {
    const confirm = vi.fn((_message: string) => true);
    vi.stubGlobal('confirm', confirm);
    const linkedReading: ResourceItem = {
      ...systemsReading,
      commitments: [
        { id: 'commitment_1', title: 'Study databases', state: 'active', role: 'supporting' },
      ],
    };
    const client = createFakeResourcesClient([databaseCourse, linkedReading]);
    render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Database course/ });

    fireEvent.click(screen.getByRole('button', { name: 'Delete resource' }));

    expect(confirm).toHaveBeenCalledTimes(1);
    const confirmation = confirm.mock.calls[0]?.[0] as string;
    expect(confirmation).toContain('evaluation');
    expect(confirmation).toContain('Commitments using it are kept');
    expect(confirmation).toContain('other resource links');

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Database course/ })).toBeNull();
    });
    expect(client.resources.map((resource) => resource.id)).toEqual(['resource_2']);
    expect(client.resources.some((resource) => resource.latest_evaluation !== null)).toBe(false);
    expect(client.commitments).toEqual([
      {
        id: 'commitment_1',
        title: 'Study databases',
        state: 'active',
        main_resource_id: null,
        supporting_resource_ids: ['resource_2'],
      },
    ]);
    expect(await screen.findByRole('article', { name: 'Systems reading list' })).toBeTruthy();
  });

  it('keeps the resource when the delete confirm is declined', async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const client = createFakeResourcesClient([databaseCourse]);
    render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Database course/ });

    fireEvent.click(screen.getByRole('button', { name: 'Delete resource' }));

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(client.resources).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Database course/ })).toBeTruthy();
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
