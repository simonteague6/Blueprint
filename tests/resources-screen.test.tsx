// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { ResourceItem } from '../src/operations/types.js';
import { localToday } from '../src/shared/today.js';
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

function changeField(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function addInspectedRow(label: string, url: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Add inspected' }));
  const rows = screen.getAllByLabelText(/^Inspected label/);
  const index = rows.length;
  changeField(`Inspected label ${index}`, label);
  changeField(`Inspected URL ${index}`, url);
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

  it('hides the query and fragment in the detail link while linking to the full URL', async () => {
    const article: ResourceItem = {
      ...systemsReading,
      id: 'resource_3',
      title: 'Web article',
      url: 'https://example.com/post?id=7#notes',
    };
    const client = createFakeResourcesClient([article]);
    render(<ResourcesScreen client={client} />);

    await screen.findByRole('button', { name: /Web article/ });
    const detail = screen.getByRole('article', { name: 'Web article' });
    const link = within(detail).getByRole('link', { name: 'https://example.com/post' });

    expect(link.getAttribute('href')).toBe('https://example.com/post?id=7#notes');
    expect(link.getAttribute('title')).toBe('https://example.com/post?id=7#notes');
    expect(within(detail).queryByText('https://example.com/post?id=7#notes')).toBeNull();
  });

  it('keeps the scheme-less URL visible when it hides the query and fragment', async () => {
    const article: ResourceItem = {
      ...systemsReading,
      id: 'resource_3',
      title: 'Python library',
      url: 'docs.python.org/library?highlight=os#os',
    };
    const client = createFakeResourcesClient([article]);
    render(<ResourcesScreen client={client} />);

    await screen.findByRole('button', { name: /Python library/ });
    const detail = screen.getByRole('article', { name: 'Python library' });
    const link = within(detail).getByRole('link', { name: 'docs.python.org/library' });

    expect(link.getAttribute('href')).toBe('https://docs.python.org/library?highlight=os#os');
    expect(link.getAttribute('title')).toBe('docs.python.org/library?highlight=os#os');
  });

  it('falls back to the raw string when the stored URL cannot be parsed', async () => {
    const broken: ResourceItem = {
      ...systemsReading,
      id: 'resource_3',
      title: 'Broken link',
      url: 'https://not a url/post?x=1',
    };
    const client = createFakeResourcesClient([broken]);
    render(<ResourcesScreen client={client} />);

    await screen.findByRole('button', { name: /Broken link/ });
    const detail = screen.getByRole('article', { name: 'Broken link' });
    const link = within(detail).getByRole('link', { name: 'https://not a url/post?x=1' });

    expect(link.getAttribute('href')).toBe('https://not a url/post?x=1');
    expect(link.getAttribute('title')).toBe('https://not a url/post?x=1');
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

  it('edits an existing evaluation and keeps the row evaluated', async () => {
    const client = createFakeResourcesClient([databaseCourse, systemsReading]);
    render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Database course/ });

    fireEvent.click(screen.getByRole('button', { name: 'Edit evaluation' }));

    expect((screen.getByLabelText('Review date') as HTMLInputElement).value).toBe('2026-03-02');
    expect((screen.getByLabelText('Verdict') as HTMLInputElement).value).toBe(
      'A good fit for the backend goal.',
    );
    expect((screen.getByLabelText('Prerequisites') as HTMLInputElement).value).toBe(
      'Basic SQL knowledge.',
    );
    expect((screen.getByLabelText('Overlap') as HTMLInputElement).value).toBe(
      'Some familiar SQL concepts.',
    );
    expect((screen.getByLabelText('Cost/time') as HTMLInputElement).value).toBe(
      'Free. About eight hours.',
    );
    expect((screen.getByLabelText('Not inspected') as HTMLInputElement).value).toBe(
      'Exercises were not reviewed.',
    );
    expect((screen.getByLabelText('Revisit') as HTMLInputElement).value).toBe(
      'After the SQL refresher.',
    );
    expect((screen.getByLabelText('Inspected label 1') as HTMLInputElement).value).toBe(
      'Course syllabus',
    );
    expect((screen.getByLabelText('Inspected URL 1') as HTMLInputElement).value).toBe(
      'https://example.com/databases/syllabus',
    );

    changeField('Review date', '2026-11-18');
    changeField('Verdict', 'Now a strong fit.');
    changeField('Inspected label 1', 'Updated syllabus');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const detail = await screen.findByRole('article', { name: 'Database course' });
    expect(within(detail).getByText('Reviewed Nov 18, 2026')).toBeTruthy();
    expect(within(detail).getByText('Now a strong fit.')).toBeTruthy();
    expect(within(detail).getByRole('link', { name: 'Updated syllabus' })).toBeTruthy();
    expect(screen.queryByLabelText('Verdict')).toBeNull();

    const row = screen.getByRole('button', { name: /Database course/ });
    expect(within(row).getByText('Evaluated')).toBeTruthy();
    expect(client.resources[0]?.latest_evaluation).toMatchObject({
      review_date: '2026-11-18',
      verdict: 'Now a strong fit.',
      inspected: [{ label: 'Updated syllabus', url: 'https://example.com/databases/syllabus' }],
    });
  });

  it('adds an evaluation with a default review date and flips the row marker', async () => {
    const client = createFakeResourcesClient([databaseCourse, systemsReading]);
    render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Systems reading list/ });

    fireEvent.click(screen.getByRole('button', { name: /Systems reading list/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add evaluation' }));

    expect((screen.getByLabelText('Review date') as HTMLInputElement).value).toBe(localToday());

    changeField('Verdict', 'Worth a closer look.');
    changeField('Prerequisites', 'Python basics.');
    changeField('Overlap', 'Little overlap with current work.');
    changeField('Cost/time', 'Free. About six hours.');
    changeField('Not inspected', 'The exercises.');
    addInspectedRow('Python docs', 'https://docs.python.org/3/library/');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const detail = await screen.findByRole('article', { name: 'Systems reading list' });
    expect(within(detail).getByText(/^Reviewed /)).toBeTruthy();
    expect(within(detail).getByText('Worth a closer look.')).toBeTruthy();
    expect(within(detail).getByRole('link', { name: 'Python docs' })).toBeTruthy();

    const row = screen.getByRole('button', { name: /Systems reading list/ });
    expect(within(row).getByText('Evaluated')).toBeTruthy();
    expect(client.resources[1]?.latest_evaluation).toMatchObject({
      review_date: localToday(),
      verdict: 'Worth a closer look.',
      inspected: [{ label: 'Python docs', url: 'https://docs.python.org/3/library/' }],
      revisit: null,
    });
  });

  it('removes an evaluation and keeps the resource', async () => {
    const client = createFakeResourcesClient([databaseCourse, systemsReading]);
    render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Database course/ });

    fireEvent.click(screen.getByRole('button', { name: 'Remove evaluation' }));

    const detail = await screen.findByRole('article', { name: 'Database course' });
    expect(within(detail).getByText('Not evaluated')).toBeTruthy();
    expect(within(detail).queryByText('Verdict')).toBeNull();

    const row = screen.getByRole('button', { name: /Database course/ });
    expect(within(row).getByText('Not evaluated')).toBeTruthy();
    expect(client.resources[0]).toMatchObject({
      id: 'resource_1',
      title: 'Database course',
      latest_evaluation: null,
    });
  });

  it('shows a refused evaluation save in the editor and keeps it open', async () => {
    const client = createFakeResourcesClient([databaseCourse, systemsReading]);
    render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Systems reading list/ });

    fireEvent.click(screen.getByRole('button', { name: /Systems reading list/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add evaluation' }));
    changeField('Verdict', 'Worth a look 🎉');
    changeField('Prerequisites', 'None.');
    changeField('Overlap', 'None.');
    changeField('Cost/time', 'Free.');
    changeField('Not inspected', 'Everything else.');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('emoji');
    expect((screen.getByLabelText('Verdict') as HTMLInputElement).value).toBe('Worth a look 🎉');
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(client.resources[1]?.latest_evaluation).toBeNull();
  });

  it('shows evaluation counters only near the 280 limit', async () => {
    const client = createFakeResourcesClient([databaseCourse, systemsReading]);
    render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Systems reading list/ });

    fireEvent.click(screen.getByRole('button', { name: /Systems reading list/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add evaluation' }));

    changeField('Verdict', 'v'.repeat(259));
    expect(screen.queryByText('259/280')).toBeNull();
    changeField('Verdict', 'v'.repeat(260));
    expect(screen.getByText('260/280')).toBeTruthy();

    changeField('Verdict', 'Short.');
    changeField('Revisit', 'r'.repeat(260));
    expect(screen.getByText('260/280')).toBeTruthy();
  });

  it('caps inspected rows at five and lets rows be removed', async () => {
    const client = createFakeResourcesClient([databaseCourse, systemsReading]);
    render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Systems reading list/ });

    fireEvent.click(screen.getByRole('button', { name: /Systems reading list/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add evaluation' }));

    for (let index = 1; index <= 5; index += 1) {
      addInspectedRow(`Page ${index}`, `https://example.com/${index}`);
    }
    expect(screen.getAllByLabelText(/^Inspected label /)).toHaveLength(5);
    expect(screen.queryByRole('button', { name: 'Add inspected' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Remove inspected 3' }));
    expect(screen.getAllByLabelText(/^Inspected label /)).toHaveLength(4);
    expect((screen.getByLabelText('Inspected label 3') as HTMLInputElement).value).toBe('Page 4');
    expect(screen.getByRole('button', { name: 'Add inspected' })).toBeTruthy();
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
        type: 'course',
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

  it('makes a resource a planned commitment linked as main', async () => {
    const unlinkedResource: ResourceItem = {
      id: 'resource_3',
      title: 'Rust book',
      url: 'https://example.com/rust',
      note: null,
      saved_date: '2026-04-01',
      latest_evaluation: null,
      commitments: [],
    };
    const client = createFakeResourcesClient([unlinkedResource]);
    render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Rust book/ });

    fireEvent.click(screen.getByRole('button', { name: 'Make this a commitment' }));
    expect(screen.getByText('Main resource: Rust book')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Study Rust' } });
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'reading' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const detail = await screen.findByRole('article', { name: 'Rust book' });
    expect(within(detail).getByText('Study Rust')).toBeTruthy();
    expect(within(detail).getByText('Main')).toBeTruthy();
    expect(within(detail).getByText('Planned')).toBeTruthy();
    expect(screen.queryByLabelText('Type')).toBeNull();

    expect(client.commitments).toEqual([
      {
        id: 'commitment_1',
        title: 'Study Rust',
        type: 'reading',
        state: 'planned',
        main_resource_id: 'resource_3',
        supporting_resource_ids: [],
      },
    ]);
  });

  it('attaches a resource to an existing commitment as supporting without another commitment', async () => {
    const client = createFakeResourcesClient([databaseCourse, systemsReading]);
    render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Systems reading list/ });

    fireEvent.click(screen.getByRole('button', { name: /Systems reading list/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to an existing commitment' }));

    const commitment = await screen.findByLabelText('Commitment');
    fireEvent.change(commitment, { target: { value: 'commitment_1' } });
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'supporting' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const detail = await screen.findByRole('article', { name: 'Systems reading list' });
    expect(within(detail).getByText('Study databases')).toBeTruthy();
    expect(within(detail).getAllByText('Supporting')).toHaveLength(2);
    expect(within(detail).getByText('Active')).toBeTruthy();

    expect(client.commitments).toHaveLength(2);
    expect(client.commitments[0]).toMatchObject({
      id: 'commitment_1',
      main_resource_id: 'resource_1',
      supporting_resource_ids: ['resource_2'],
    });
    expect(client.commitments[1]).toMatchObject({
      id: 'commitment_2',
      supporting_resource_ids: ['resource_2'],
    });
  });

  it('shows one resource as main on one commitment and supporting on another', async () => {
    const client = createFakeResourcesClient([databaseCourse, systemsReading]);
    render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Database course/ });

    fireEvent.click(screen.getByRole('button', { name: 'Add to an existing commitment' }));
    fireEvent.change(await screen.findByLabelText('Commitment'), {
      target: { value: 'commitment_2' },
    });
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'supporting' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const detail = await screen.findByRole('article', { name: 'Database course' });
    expect(within(detail).getByText('Study databases')).toBeTruthy();
    expect(within(detail).getByText('Main')).toBeTruthy();
    expect(within(detail).getByText('Active')).toBeTruthy();
    expect(within(detail).getByText('Read SICP')).toBeTruthy();
    expect(within(detail).getByText('Supporting')).toBeTruthy();
    expect(within(detail).getByText('Planned')).toBeTruthy();
    expect(client.commitments).toHaveLength(2);
  });

  it('never creates or changes a commitment when a resource is added, edited, or evaluated', async () => {
    const client = createFakeResourcesClient([databaseCourse]);
    render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Database course/ });
    const commitmentsBefore = structuredClone(client.commitments);

    addResource({ title: 'Rust book', url: 'https://example.com/rust' });
    const detail = await screen.findByRole('article', { name: 'Rust book' });
    expect(detail).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Edit resource' }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Rust book revised' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { level: 2, name: 'Rust book revised' });

    fireEvent.click(screen.getByRole('button', { name: 'Add evaluation' }));
    changeField('Verdict', 'Worth reading.');
    changeField('Prerequisites', 'Basic Rust.');
    changeField('Overlap', 'Little overlap.');
    changeField('Cost/time', 'Free. Ten hours.');
    changeField('Not inspected', 'The exercises.');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('article', { name: 'Rust book revised' });
    expect(screen.getByText('Worth reading.')).toBeTruthy();

    expect(client.commitments).toEqual(commitmentsBefore);
    expect(client.commitments).toHaveLength(1);
    expect(client.commitments[0]?.state).toBe('active');
  });

  it('surfaces a refused attach in the form and keeps it open', async () => {
    const client = createFakeResourcesClient([databaseCourse]);
    render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Database course/ });

    fireEvent.click(screen.getByRole('button', { name: 'Add to an existing commitment' }));
    await screen.findByLabelText('Commitment');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('main_resource_id must not also appear');
    expect(screen.getByLabelText('Commitment')).toBeTruthy();
    expect(client.commitments[0]?.supporting_resource_ids).toEqual([]);
  });

  it('says quietly when there is no commitment to attach to', async () => {
    const unlinkedResource: ResourceItem = {
      ...systemsReading,
      commitments: [],
    };
    const client = createFakeResourcesClient([unlinkedResource]);
    render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Systems reading list/ });

    fireEvent.click(screen.getByRole('button', { name: 'Add to an existing commitment' }));

    expect(await screen.findByText('No commitments to add to yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('No commitments to add to yet.')).toBeNull();
    expect(client.commitments).toEqual([]);
  });

  it('attaches a resource as main to an existing commitment', async () => {
    const client = createFakeResourcesClient([databaseCourse, systemsReading]);
    render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Database course/ });

    fireEvent.click(screen.getByRole('button', { name: 'Add to an existing commitment' }));
    fireEvent.change(await screen.findByLabelText('Commitment'), {
      target: { value: 'commitment_2' },
    });
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'main' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const detail = await screen.findByRole('article', { name: 'Database course' });
    expect(within(detail).getAllByText('Main')).toHaveLength(2);
    expect(client.commitments).toHaveLength(2);
    expect(client.commitments[1]).toMatchObject({
      id: 'commitment_2',
      state: 'planned',
      main_resource_id: 'resource_1',
      supporting_resource_ids: ['resource_2'],
    });
  });

  it('names each action and editor after its purpose and heads the commitments section', async () => {
    const client = createFakeResourcesClient([databaseCourse, systemsReading]);
    render(<ResourcesScreen client={client} />);
    await screen.findByRole('button', { name: /Database course/ });

    const detail = screen.getByRole('article', { name: 'Database course' });
    expect(within(detail).getByRole('heading', { level: 3, name: 'Commitments' })).toBeTruthy();
    expect(within(detail).getByRole('button', { name: 'Make this a commitment' })).toBeTruthy();
    expect(
      within(detail).getByRole('button', { name: 'Add to an existing commitment' }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add resource' }));
    expect(screen.getByRole('form', { name: 'Add resource' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: 'Edit resource' }));
    expect(screen.getByRole('form', { name: 'Edit resource' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: 'Edit evaluation' }));
    expect(screen.getByRole('form', { name: 'Edit evaluation' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: 'Make this a commitment' }));
    expect(screen.getByRole('form', { name: 'Make this a commitment' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: 'Add to an existing commitment' }));
    expect(await screen.findByRole('form', { name: 'Add to an existing commitment' })).toBeTruthy();
  });

  it('keeps the Add resource heading and title field ids distinct', async () => {
    const client = createFakeResourcesClient([]);
    render(<ResourcesScreen client={client} />);
    await screen.findByText('No resources saved yet.');

    fireEvent.click(screen.getByRole('button', { name: 'Add resource' }));
    expect(screen.getByRole('form', { name: 'Add resource' })).toBeTruthy();

    const heading = screen.getByRole('heading', { level: 2, name: 'Add resource' });
    const title = screen.getByLabelText('Title');
    expect(heading.id).not.toBe('');
    expect(title.id).not.toBe('');
    expect(heading.id).not.toBe(title.id);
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
