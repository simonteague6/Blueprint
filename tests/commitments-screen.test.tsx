// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { ApplyChangesRequest } from '../src/operations/operations.js';
import type { Operations } from '../src/operations/types.js';
import { fixedToday } from '../src/shared/today.js';
import { CommitmentsScreen } from '../src/ui/commitments/CommitmentsScreen.js';
import type { CommitmentsClient } from '../src/ui/commitments/client.js';
import {
  listCommitments,
  listPeriods,
  listResources,
  readCommitment,
  readGoal,
  readResource,
} from './helpers.js';
import { openTestDataset, type TestDataset } from './harness.js';

const TODAY = fixedToday('2026-09-15');

/** The screen talks to the real operations layer, as the HTTP client does. */
function clientFor(getDataset: () => TestDataset): CommitmentsClient {
  return {
    async listCommitments(request) {
      return getDataset().operations.listCommitments(request);
    },
    async getCommitment(id) {
      return getDataset().operations.getCommitment(id);
    },
    async listPeriods(request) {
      return getDataset().operations.listPeriods(request);
    },
    async listGoals(request) {
      return getDataset().operations.listGoals(request);
    },
    async listResources(request) {
      return getDataset().operations.listResources(request);
    },
    async applyChanges(request) {
      return getDataset().operations.applyChanges(request);
    },
  };
}

function seed(operations: Operations) {
  const request: ApplyChangesRequest = {
    read_tokens: [],
    changes: [
      {
        op: 'create_period',
        ref: 'fall',
        data: { name: 'Fall 2026', start_date: '2026-08-24', end_date: '2026-12-11' },
      },
      {
        op: 'create_period',
        ref: 'winter',
        data: { name: 'Winter 2027', start_date: '2027-01-04', end_date: '2027-04-16' },
      },
      {
        op: 'create_period',
        ref: 'spring',
        data: { name: 'Spring 2027', start_date: '2027-01-11', end_date: '2027-05-07' },
      },
      {
        op: 'create_goal',
        ref: 'systems',
        data: {
          title: 'Learn systems',
          specific: 'Understand how storage engines work',
          measurable: 'Explain the design in my own notes',
          achievable: 'Two evenings a week',
          relevant: 'It grounds the backend work',
          target_timeframe: 'By the end of the year',
        },
      },
      {
        op: 'create_goal',
        ref: 'portfolio',
        data: {
          title: 'Build a portfolio',
          specific: 'Ship two projects',
          measurable: 'Both are deployed',
          achievable: 'One project a term',
          relevant: 'It makes the learning visible',
          target_timeframe: 'By next summer',
        },
      },
      {
        op: 'create_resource',
        ref: 'materials',
        data: { title: 'Course materials' },
      },
      {
        op: 'create_resource',
        ref: 'book',
        data: { title: 'SICP book' },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Data Structures',
          type: 'university_course',
          workload: 'medium',
          course_code: 'CS 2124',
          credits: 300,
          period_ids: [{ ref: 'fall' }, { ref: 'winter' }],
          goal_ids: [{ ref: 'systems' }],
          main_resource_id: { ref: 'materials' },
          supporting_resource_ids: [{ ref: 'book' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Read SICP',
          type: 'reading',
          workload: 'light',
          period_ids: [{ ref: 'fall' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Build Blueprint',
          type: 'project',
          workload: 'heavy',
          period_ids: [{ ref: 'fall' }],
        },
      },
    ],
  };
  const result = operations.applyChanges(request);
  if (!result.applied) throw new Error(JSON.stringify(result.errors));
}

describe('commitments screen', () => {
  let dataset: TestDataset | undefined;

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    dataset?.remove();
    dataset = undefined;
  });

  function open() {
    dataset = openTestDataset({ today: TODAY });
    seed(dataset.operations);
    return clientFor(() => {
      if (!dataset) throw new Error('The dataset is closed.');
      return dataset;
    });
  }

  function detail() {
    return screen.getByRole('region', { name: 'Commitment detail' });
  }

  function page() {
    return screen.getByRole('region', { name: 'Commitments' });
  }

  function list() {
    return screen.getByRole('region', { name: 'Commitments list' });
  }

  function fact(panel: HTMLElement, label: string) {
    const row = [...panel.querySelectorAll('.commitment-facts > div')].find(
      (candidate) => candidate.querySelector('dt')?.textContent === label,
    );
    if (row === undefined) throw new Error(`The ${label} fact is missing.`);
    return row.querySelector('dd')?.textContent ?? '';
  }

  async function openCommitment(title: string) {
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${title}`) }));
    const panel = await screen.findByRole('region', { name: 'Commitment detail' });
    await within(panel).findByRole('heading', { name: title });
    return panel;
  }

  it('places the selected detail beside the list and returns to one column when closed', async () => {
    const client = open();
    render(<CommitmentsScreen client={client} />);

    expect(await screen.findByRole('heading', { name: 'Commitments' })).toBeTruthy();
    expect(page().className).toBe('commitments');
    expect(screen.queryByRole('region', { name: 'Commitment detail' })).toBeNull();

    const panel = await openCommitment('Data Structures');

    expect(page().className).toContain('editing');
    expect(list().nextElementSibling).toBe(panel);
    expect(page().children).toHaveLength(2);

    fireEvent.click(within(panel).getByRole('button', { name: 'Edit Data Structures' }));
    expect(within(panel).getByRole('form', { name: 'Edit commitment' })).toBeTruthy();
    expect(list().nextElementSibling).toBe(panel);
    fireEvent.click(within(panel).getByRole('button', { name: 'Cancel' }));

    fireEvent.click(within(panel).getByRole('button', { name: 'Close Data Structures' }));
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Commitment detail' })).toBeNull();
    });
    expect(page().className).toBe('commitments');
    expect(page().children).toHaveLength(1);
  });

  it('renders the five state controls at equal width in one row', async () => {
    const client = open();
    render(<CommitmentsScreen client={client} />);
    const panel = await openCommitment('Data Structures');

    const group = within(panel).getByRole('group', { name: 'State' });
    const controls = within(group).getAllByRole('button');
    expect(controls.map((control) => control.textContent)).toEqual([
      'Planned',
      'Active',
      'Paused',
      'Completed',
      'Dropped',
    ]);
    expect(group.children).toHaveLength(5);
    for (const control of controls) {
      expect(control.classList.contains('commitment-state')).toBe(true);
    }
  });

  it('opens a compact detail with the title, workload, state, and placement names but no form', async () => {
    const client = open();
    render(<CommitmentsScreen client={client} />);

    expect(await screen.findByRole('heading', { name: 'Commitments' })).toBeTruthy();
    const panel = await openCommitment('Data Structures');

    expect(within(panel).getByRole('heading', { name: 'Data Structures' })).toBeTruthy();
    expect(within(panel).getByText('Medium')).toBeTruthy();
    expect(
      within(panel).getByRole('button', { name: 'Planned' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(within(panel).getByText('Fall 2026')).toBeTruthy();
    expect(within(panel).getByText('Winter 2027')).toBeTruthy();
    expect(panel.querySelectorAll('form, input, select, textarea')).toHaveLength(0);
    expect(within(panel).queryByRole('button', { name: /save|cancel/i })).toBeNull();
  });

  it('shows course code and credits only for university courses', async () => {
    const client = open();
    render(<CommitmentsScreen client={client} />);

    const university = await openCommitment('Data Structures');
    expect(within(university).getByText('CS 2124')).toBeTruthy();
    expect(within(university).getByText('Credits')).toBeTruthy();
    expect(within(university).getByText('3')).toBeTruthy();
    expect(within(university).getByText('University course')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Read SICP/ }));
    const reading = await screen.findByRole('region', { name: 'Commitment detail' });
    await within(reading).findByRole('heading', { name: 'Read SICP' });

    expect(within(reading).queryByText('CS 2124')).toBeNull();
    expect(within(reading).queryByText('Credits')).toBeNull();
    expect(within(reading).getByText('Reading')).toBeTruthy();
    expect(within(reading).getByText('Light')).toBeTruthy();
    expect(within(reading).getByText('Fall 2026')).toBeTruthy();
  });

  it('renders workload, state, and placements for every commitment type', async () => {
    const client = open();
    const periods = listPeriods(dataset!.operations);
    const fall = periods.items.find((period) => period.name === 'Fall 2026');
    if (fall === undefined) throw new Error('Fall 2026 is missing.');
    const added = dataset!.operations.applyChanges({
      read_tokens: [periods.read_token],
      changes: [
        {
          op: 'create_commitment',
          data: {
            title: 'Algorithms',
            type: 'course',
            workload: 'light',
            period_ids: [fall.id],
          },
        },
        {
          op: 'create_commitment',
          data: {
            title: 'Cloud Certificate',
            type: 'certification',
            workload: 'medium',
            period_ids: [fall.id],
          },
        },
        {
          op: 'create_commitment',
          data: {
            title: 'Rust Videos',
            type: 'video',
            workload: 'heavy',
            period_ids: [fall.id],
          },
        },
        {
          op: 'create_commitment',
          data: {
            title: 'Guitar Practice',
            type: 'practice',
            workload: 'light',
            period_ids: [fall.id],
          },
        },
      ],
    });
    if (!added.applied) throw new Error(JSON.stringify(added.errors));
    render(<CommitmentsScreen client={client} />);

    const rows = [
      { title: 'Data Structures', type: 'University course', workload: 'Medium' },
      { title: 'Read SICP', type: 'Reading', workload: 'Light' },
      { title: 'Build Blueprint', type: 'Project', workload: 'Heavy' },
      { title: 'Algorithms', type: 'Course', workload: 'Light' },
      { title: 'Cloud Certificate', type: 'Certification', workload: 'Medium' },
      { title: 'Rust Videos', type: 'Video', workload: 'Heavy' },
      { title: 'Guitar Practice', type: 'Practice', workload: 'Light' },
    ];

    for (const row of rows) {
      const panel = await openCommitment(row.title);
      expect(within(panel).getByText(row.type)).toBeTruthy();
      expect(within(panel).getByText('Workload')).toBeTruthy();
      expect(within(panel).getByText(row.workload)).toBeTruthy();
      expect(
        within(within(panel).getByRole('group', { name: 'State' }))
          .getByRole('button', { name: 'Planned' })
          .getAttribute('aria-pressed'),
      ).toBe('true');
      expect(within(panel).getByText('Placements')).toBeTruthy();
      expect(within(panel).getByText('Fall 2026')).toBeTruthy();

      if (row.type === 'University course') {
        expect(within(panel).getByText('CS 2124')).toBeTruthy();
        expect(within(panel).getByText('Credits')).toBeTruthy();
        expect(within(panel).getByText('3')).toBeTruthy();
      } else {
        expect(within(panel).queryByText('CS 2124')).toBeNull();
        expect(within(panel).queryByText('Credits')).toBeNull();
      }
    }
  });

  it('shows Unknown credits when a university course has none recorded', async () => {
    const client = open();
    const created = dataset!.operations.applyChanges({
      read_tokens: [],
      changes: [
        {
          op: 'create_commitment',
          data: { title: 'History of Computing', type: 'university_course' },
        },
      ],
    });
    if (!created.applied) throw new Error(JSON.stringify(created.errors));
    render(<CommitmentsScreen client={client} />);

    const panel = await openCommitment('History of Computing');
    expect(within(panel).getByText('Credits')).toBeTruthy();
    expect(within(panel).getByText('Unknown')).toBeTruthy();
  });

  it('saves the edit form and replaces the whole placement set in one write', async () => {
    const client = open();
    render(<CommitmentsScreen client={client} />);
    const panel = await openCommitment('Data Structures');

    fireEvent.click(within(panel).getByRole('button', { name: 'Edit Data Structures' }));
    const form = within(panel).getByRole('form', { name: 'Edit commitment' });
    fireEvent.change(within(form).getByLabelText('Course code'), {
      target: { value: 'CS 3500' },
    });
    fireEvent.change(within(form).getByLabelText('Credits'), { target: { value: '4.5' } });
    fireEvent.change(within(form).getByLabelText('Workload'), { target: { value: 'heavy' } });
    fireEvent.click(within(form).getByLabelText('Fall 2026'));
    fireEvent.click(within(form).getByLabelText('Spring 2027'));
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(within(panel).queryByRole('form')).toBeNull();
    });
    const saved = readCommitment(dataset!.operations, 'commitment_1').item;
    expect(saved).toMatchObject({
      course_code: 'CS 3500',
      credits: 450,
      workload: 'heavy',
    });
    expect(saved.periods.map((period) => period.name)).toEqual(['Winter 2027', 'Spring 2027']);
    expect(within(panel).getByText('CS 3500')).toBeTruthy();
    expect(within(panel).getByText('Heavy')).toBeTruthy();
  });

  it('offers course code and credits only while editing a university course', async () => {
    const client = open();
    render(<CommitmentsScreen client={client} />);

    const university = await openCommitment('Data Structures');
    fireEvent.click(within(university).getByRole('button', { name: 'Edit Data Structures' }));
    const universityForm = within(university).getByRole('form', { name: 'Edit commitment' });
    expect(within(universityForm).getByLabelText('Course code')).toBeTruthy();
    expect(within(universityForm).getByLabelText('Credits')).toBeTruthy();
    expect(within(universityForm).getByLabelText('Workload')).toBeTruthy();
    fireEvent.click(within(universityForm).getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: /^Read SICP/ }));
    const reading = await screen.findByRole('region', { name: 'Commitment detail' });
    await within(reading).findByRole('heading', { name: 'Read SICP' });
    fireEvent.click(within(reading).getByRole('button', { name: 'Edit Read SICP' }));
    const readingForm = within(reading).getByRole('form', { name: 'Edit commitment' });
    expect(within(readingForm).queryByLabelText('Course code')).toBeNull();
    expect(within(readingForm).queryByLabelText('Credits')).toBeNull();
    expect(within(readingForm).getByLabelText('Workload')).toBeTruthy();
    expect(within(readingForm).getByLabelText('Fall 2026')).toBeTruthy();
  });

  it('discards the draft on Cancel, Close, and Escape without saving anything', async () => {
    const client = open();
    render(<CommitmentsScreen client={client} />);
    const panel = await openCommitment('Data Structures');
    const original = readCommitment(dataset!.operations, 'commitment_1').item;

    for (const discard of ['Cancel', 'Close', 'Escape'] as const) {
      fireEvent.click(within(panel).getByRole('button', { name: 'Edit Data Structures' }));
      const form = within(panel).getByRole('form', { name: 'Edit commitment' });
      fireEvent.change(within(form).getByLabelText('Course code'), {
        target: { value: 'CHANGED' },
      });
      fireEvent.change(within(form).getByLabelText('Workload'), { target: { value: 'heavy' } });
      if (discard === 'Escape') {
        fireEvent.keyDown(within(panel).getByRole('button', { name: 'Planned' }), {
          key: 'Escape',
        });
      } else {
        fireEvent.click(within(form).getByRole('button', { name: discard }));
      }

      await waitFor(() => {
        expect(within(panel).queryByRole('form')).toBeNull();
      });
      expect(readCommitment(dataset!.operations, 'commitment_1').item).toEqual(original);
    }

    fireEvent.click(within(panel).getByRole('button', { name: 'Edit Data Structures' }));
    const reopened = within(panel).getByRole('form', { name: 'Edit commitment' });
    expect((within(reopened).getByLabelText('Course code') as HTMLInputElement).value).toBe(
      'CS 2124',
    );
  });

  it('keeps the draft untouched when the state changes while the form is open', async () => {
    const client = open();
    render(<CommitmentsScreen client={client} />);
    const panel = await openCommitment('Data Structures');

    fireEvent.click(within(panel).getByRole('button', { name: 'Edit Data Structures' }));
    const form = within(panel).getByRole('form', { name: 'Edit commitment' });
    fireEvent.change(within(form).getByLabelText('Course code'), {
      target: { value: 'CS 9000' },
    });
    fireEvent.change(within(form).getByLabelText('Workload'), { target: { value: 'heavy' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Active' }));

    await waitFor(() => {
      expect(
        within(panel).getByRole('button', { name: 'Active' }).getAttribute('aria-pressed'),
      ).toBe('true');
    });
    const stillOpen = within(panel).getByRole('form', { name: 'Edit commitment' });
    expect((within(stillOpen).getByLabelText('Course code') as HTMLInputElement).value).toBe(
      'CS 9000',
    );
    expect((within(stillOpen).getByLabelText('Workload') as HTMLSelectElement).value).toBe('heavy');
    expect(readCommitment(dataset!.operations, 'commitment_1').item).toMatchObject({
      state: 'active',
      course_code: 'CS 2124',
      workload: 'medium',
    });

    fireEvent.click(within(stillOpen).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(within(panel).queryByRole('form')).toBeNull();
    });
    expect(readCommitment(dataset!.operations, 'commitment_1').item).toMatchObject({
      state: 'active',
      course_code: 'CS 9000',
      workload: 'heavy',
    });
  });

  it('creates a planned commitment through independent creation and opens it', async () => {
    const client = open();
    render(<CommitmentsScreen client={client} />);
    expect(await screen.findByRole('button', { name: '+ New commitment' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '+ New commitment' }));
    const form = screen.getByRole('form', { name: 'New commitment' });
    expect(page().className).toContain('editing');
    expect(within(screen.getByRole('dialog', { name: 'New commitment' })).getByRole('form')).toBe(
      form,
    );
    fireEvent.change(within(form).getByLabelText('Title'), {
      target: { value: 'Learn Rust' },
    });
    fireEvent.change(within(form).getByLabelText('Type'), { target: { value: 'project' } });
    expect(within(form).queryByLabelText('Course code')).toBeNull();
    expect(within(form).queryByLabelText('Credits')).toBeNull();
    fireEvent.change(within(form).getByLabelText('Workload'), { target: { value: 'medium' } });
    fireEvent.click(within(form).getByLabelText('Winter 2027'));
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(screen.queryByRole('form', { name: 'New commitment' })).toBeNull();
    });
    const panel = screen.getByRole('region', { name: 'Commitment detail' });
    expect(within(panel).getByRole('heading', { name: 'Learn Rust' })).toBeTruthy();
    expect(
      within(panel).getByRole('button', { name: 'Planned' }).getAttribute('aria-pressed'),
    ).toBe('true');

    const summary = listCommitments(dataset!.operations).items.find(
      (commitment) => commitment.title === 'Learn Rust',
    );
    expect(summary).toBeTruthy();
    const saved = readCommitment(dataset!.operations, summary!.id).item;
    expect(saved).toMatchObject({
      title: 'Learn Rust',
      type: 'project',
      state: 'planned',
      workload: 'medium',
      course_code: null,
      credits: null,
    });
    expect(saved.periods.map((period) => period.name)).toEqual(['Winter 2027']);
  });

  it('keeps course details off a type that is not a university course', async () => {
    const client = open();
    render(<CommitmentsScreen client={client} />);
    fireEvent.click(await screen.findByRole('button', { name: '+ New commitment' }));
    const form = screen.getByRole('form', { name: 'New commitment' });

    fireEvent.change(within(form).getByLabelText('Title'), {
      target: { value: 'Networking notes' },
    });
    fireEvent.change(within(form).getByLabelText('Type'), {
      target: { value: 'university_course' },
    });
    fireEvent.change(within(form).getByLabelText('Course code'), {
      target: { value: 'CS 200' },
    });
    fireEvent.change(within(form).getByLabelText('Credits'), { target: { value: '2' } });
    fireEvent.change(within(form).getByLabelText('Type'), { target: { value: 'reading' } });
    expect(within(form).queryByLabelText('Course code')).toBeNull();
    expect(within(form).queryByLabelText('Credits')).toBeNull();
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(screen.queryByRole('form', { name: 'New commitment' })).toBeNull();
    });
    const created = listCommitments(dataset!.operations).items.find(
      (commitment) => commitment.title === 'Networking notes',
    );
    expect(readCommitment(dataset!.operations, created!.id).item).toMatchObject({
      type: 'reading',
      course_code: null,
      credits: null,
    });
  });

  it('names each form rule at its field and saves only valid input', async () => {
    const client = open();
    render(<CommitmentsScreen client={client} />);
    fireEvent.click(await screen.findByRole('button', { name: '+ New commitment' }));
    const form = screen.getByRole('form', { name: 'New commitment' });

    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(within(form).getByText('Title is required.')).toBeTruthy();
    expect(within(form).getByText('Type is required.')).toBeTruthy();

    fireEvent.change(within(form).getByLabelText('Title'), {
      target: { value: 'x'.repeat(141) },
    });
    fireEvent.change(within(form).getByLabelText('Type'), {
      target: { value: 'university_course' },
    });
    fireEvent.change(within(form).getByLabelText('Course code'), {
      target: { value: 'x'.repeat(17) },
    });
    fireEvent.change(within(form).getByLabelText('Credits'), { target: { value: '3.5' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(within(form).getByText('Title must be at most 140 characters.')).toBeTruthy();
    expect(within(form).getByText('Course code must be at most 16 characters.')).toBeTruthy();
    expect(listCommitments(dataset!.operations).items).toHaveLength(3);

    fireEvent.change(within(form).getByLabelText('Title'), {
      target: { value: 'Databases' },
    });
    fireEvent.change(within(form).getByLabelText('Course code'), {
      target: { value: 'CS 101' },
    });
    for (const invalid of ['100', '3.456', '99.5']) {
      fireEvent.change(within(form).getByLabelText('Credits'), { target: { value: invalid } });
      fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
      expect(
        within(form).getByText('Credits must be from 0 to 99.00 with up to two decimals.'),
      ).toBeTruthy();
    }
    expect(listCommitments(dataset!.operations).items).toHaveLength(3);

    fireEvent.change(within(form).getByLabelText('Credits'), { target: { value: '3.5' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(screen.queryByRole('form', { name: 'New commitment' })).toBeNull();
    });
    const created = listCommitments(dataset!.operations).items.find(
      (commitment) => commitment.title === 'Databases',
    );
    expect(readCommitment(dataset!.operations, created!.id).item).toMatchObject({
      type: 'university_course',
      course_code: 'CS 101',
      credits: 350,
      state: 'planned',
    });
  });

  it('shows an operation refusal by its message and keeps the draft for a retry', async () => {
    const client = open();
    render(<CommitmentsScreen client={client} />);
    const panel = await openCommitment('Data Structures');

    const current = readCommitment(dataset!.operations, 'commitment_1');
    const changed = dataset!.operations.applyChanges({
      read_tokens: [current.read_token],
      changes: [{ op: 'update_commitment', id: 'commitment_1', data: { workload: 'light' } }],
    });
    expect(changed.applied).toBe(true);

    fireEvent.click(within(panel).getByRole('button', { name: 'Edit Data Structures' }));
    const form = within(panel).getByRole('form', { name: 'Edit commitment' });
    fireEvent.change(within(form).getByLabelText('Workload'), { target: { value: 'heavy' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));

    const alert = await within(form).findByRole('alert');
    expect(alert.textContent).toContain('changed since it was read');
    expect(within(panel).getByRole('form', { name: 'Edit commitment' })).toBeTruthy();

    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(within(panel).queryByRole('form')).toBeNull();
    });
    expect(readCommitment(dataset!.operations, 'commitment_1').item.workload).toBe('heavy');
  });

  it('applies every state immediately and keeps it and the placements after a reload', async () => {
    const client = open();
    render(<CommitmentsScreen client={client} />);
    await openCommitment('Data Structures');

    const transitions = [
      ['Active', 'active'],
      ['Paused', 'paused'],
      ['Completed', 'completed'],
      ['Dropped', 'dropped'],
      ['Active', 'active'],
    ] as const;
    const placements = ['Fall 2026', 'Winter 2027'];

    for (const [label, value] of transitions) {
      fireEvent.click(within(detail()).getByRole('button', { name: label }));

      await waitFor(() => {
        expect(
          within(detail()).getByRole('button', { name: label }).getAttribute('aria-pressed'),
        ).toBe('true');
      });

      const saved = readCommitment(dataset!.operations, 'commitment_1').item;
      expect(saved.state).toBe(value);
      expect(saved.periods.map((period) => period.name)).toEqual(placements);

      const dir = dataset!.dir;
      dataset!.close();
      dataset = openTestDataset({ dir, today: TODAY });

      const reloaded = readCommitment(dataset.operations, 'commitment_1').item;
      expect(reloaded.state).toBe(value);
      expect(reloaded.periods.map((period) => period.name)).toEqual(placements);
    }

    cleanup();
    render(<CommitmentsScreen client={client} />);
    const reopened = await openCommitment('Data Structures');
    expect(
      within(reopened).getByRole('button', { name: 'Active' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(within(reopened).getByText('Fall 2026')).toBeTruthy();
    expect(within(reopened).getByText('Winter 2027')).toBeTruthy();
  });

  it('re-reads the commitment when opening it, not the list summary', async () => {
    const client = open();
    render(<CommitmentsScreen client={client} />);
    expect(await screen.findByRole('button', { name: /^Data Structures/ })).toBeTruthy();

    const current = readCommitment(dataset!.operations, 'commitment_1');
    const changed = dataset!.operations.applyChanges({
      read_tokens: [current.read_token],
      changes: [
        {
          op: 'update_commitment',
          id: 'commitment_1',
          data: { title: 'Data Structures II', state: 'active' },
        },
      ],
    });
    expect(changed.applied).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /^Data Structures/ }));
    const panel = await screen.findByRole('region', { name: 'Commitment detail' });

    expect(await within(panel).findByRole('heading', { name: 'Data Structures II' })).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Active' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('reopens a completed commitment by clearing its finished date in the same write', async () => {
    const client = open();
    const seeded = dataset!.operations.applyChanges({
      read_tokens: [],
      changes: [
        {
          op: 'create_period',
          ref: 'spring',
          data: { name: 'Spring 2026', start_date: '2026-01-05', end_date: '2026-04-10' },
        },
        {
          op: 'create_commitment',
          data: {
            title: 'Finished Course',
            type: 'course',
            state: 'completed',
            started_date: '2026-01-05',
            finished_date: '2026-04-10',
            period_ids: [{ ref: 'spring' }],
          },
        },
      ],
    });
    if (!seeded.applied) throw new Error(JSON.stringify(seeded.errors));
    const finishedId = seeded.results[1]?.id ?? '';

    render(<CommitmentsScreen client={client} />);
    const panel = await openCommitment('Finished Course');
    fireEvent.click(within(panel).getByRole('button', { name: 'Active' }));

    await waitFor(() => {
      expect(
        within(detail()).getByRole('button', { name: 'Active' }).getAttribute('aria-pressed'),
      ).toBe('true');
    });

    const saved = readCommitment(dataset!.operations, finishedId).item;
    expect(saved.state).toBe('active');
    expect(saved.finished_date).toBeNull();
    expect(saved.started_date).toBe('2026-01-05');
    expect(saved.periods.map((period) => period.name)).toEqual(['Spring 2026']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows linked goals and resources with their roles beside placements', async () => {
    const client = open();
    render(<CommitmentsScreen client={client} />);

    const linked = await openCommitment('Data Structures');
    const goals = within(linked).getByRole('list', { name: 'Goals' });
    expect(goals.textContent).toBe('Learn systems');
    expect(fact(linked, 'Main resource')).toBe('Course materials');
    expect(fact(linked, 'Supporting resources')).toBe('SICP book');
    expect(fact(linked, 'Placements')).toContain('Fall 2026');

    fireEvent.click(screen.getByRole('button', { name: /^Read SICP/ }));
    const unlinked = await screen.findByRole('region', { name: 'Commitment detail' });
    await within(unlinked).findByRole('heading', { name: 'Read SICP' });

    expect(fact(unlinked, 'Goals')).toBe('None');
    expect(fact(unlinked, 'Main resource')).toBe('None');
    expect(fact(unlinked, 'Supporting resources')).toBe('None');
    expect(fact(unlinked, 'Placements')).toBe('Fall 2026');
  });

  it('labels an untitled linked resource by its URL in the detail', async () => {
    const client = open();
    const created = dataset!.operations.applyChanges({
      read_tokens: [],
      changes: [
        {
          op: 'create_resource',
          data: { url: 'https://example.com/storage-paper' },
        },
      ],
    });
    if (!created.applied) throw new Error(JSON.stringify(created.errors));
    const resourceId = created.results[0]?.id;
    if (resourceId === undefined) throw new Error('The resource was not created.');

    const commitment = readCommitment(dataset!.operations, 'commitment_2');
    const resources = listResources(dataset!.operations);
    const linked = dataset!.operations.applyChanges({
      read_tokens: [commitment.read_token, resources.read_token],
      changes: [
        {
          op: 'update_commitment',
          id: 'commitment_2',
          data: { main_resource_id: resourceId },
        },
      ],
    });
    if (!linked.applied) throw new Error(JSON.stringify(linked.errors));

    render(<CommitmentsScreen client={client} />);
    const panel = await openCommitment('Read SICP');

    expect(fact(panel, 'Main resource')).toBe('https://example.com/storage-paper');
  });

  it('replaces the goal and resource links from the edit form', async () => {
    const client = open();
    render(<CommitmentsScreen client={client} />);
    const panel = await openCommitment('Data Structures');

    fireEvent.click(within(panel).getByRole('button', { name: 'Edit Data Structures' }));
    const form = within(panel).getByRole('form', { name: 'Edit commitment' });
    expect(
      (within(form).getByRole('checkbox', { name: 'Learn systems' }) as HTMLInputElement).checked,
    ).toBe(true);
    expect(
      (within(form).getByRole('checkbox', { name: 'SICP book' }) as HTMLInputElement).checked,
    ).toBe(true);
    expect(
      (within(form).getByRole('checkbox', { name: 'Build a portfolio' }) as HTMLInputElement)
        .checked,
    ).toBe(false);

    fireEvent.click(within(form).getByRole('checkbox', { name: 'Learn systems' }));
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Build a portfolio' }));
    fireEvent.change(within(form).getByLabelText('Main resource'), {
      target: { value: 'resource_2' },
    });

    // The chosen main is offered as supporting only after it stops being main.
    expect(within(form).queryByRole('checkbox', { name: 'SICP book' })).toBeNull();
    expect(within(form).getByRole('checkbox', { name: 'Course materials' })).toBeTruthy();
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Course materials' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(within(panel).queryByRole('form')).toBeNull();
    });
    const saved = readCommitment(dataset!.operations, 'commitment_1').item;
    expect(saved.goals.map((goal) => goal.title)).toEqual(['Build a portfolio']);
    expect(saved.resources).toEqual([
      { id: 'resource_1', title: 'Course materials', role: 'supporting' },
      { id: 'resource_2', title: 'SICP book', role: 'main' },
    ]);
    expect(fact(panel, 'Goals')).toBe('Build a portfolio');
    expect(fact(panel, 'Main resource')).toBe('SICP book');
    expect(fact(panel, 'Supporting resources')).toBe('Course materials');
  });

  it('creates a commitment with a preselected goal and chosen resources', async () => {
    const client = open();
    render(<CommitmentsScreen client={client} initialGoalId="goal_1" />);

    const form = await screen.findByRole('form', { name: 'New commitment' });
    expect(
      (within(form).getByRole('checkbox', { name: 'Learn systems' }) as HTMLInputElement).checked,
    ).toBe(true);

    fireEvent.change(within(form).getByLabelText('Title'), {
      target: { value: 'Read the storage engine paper' },
    });
    fireEvent.change(within(form).getByLabelText('Type'), { target: { value: 'reading' } });
    fireEvent.change(within(form).getByLabelText('Main resource'), {
      target: { value: 'resource_1' },
    });
    expect(within(form).queryByRole('checkbox', { name: 'Course materials' })).toBeNull();
    fireEvent.click(within(form).getByRole('checkbox', { name: 'SICP book' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(screen.queryByRole('form', { name: 'New commitment' })).toBeNull();
    });
    const created = listCommitments(dataset!.operations).items.find(
      (commitment) => commitment.title === 'Read the storage engine paper',
    );
    expect(readCommitment(dataset!.operations, created!.id).item).toMatchObject({
      goals: [{ id: 'goal_1', title: 'Learn systems' }],
      resources: [
        { id: 'resource_1', title: 'Course materials', role: 'main' },
        { id: 'resource_2', title: 'SICP book', role: 'supporting' },
      ],
    });
  });

  it('deletes behind a confirm that names what goes and what stays', async () => {
    const confirm = vi.fn((_message: string) => true);
    vi.stubGlobal('confirm', confirm);
    const client = open();
    render(<CommitmentsScreen client={client} />);
    const panel = await openCommitment('Data Structures');

    fireEvent.click(within(panel).getByRole('button', { name: 'Delete Data Structures' }));

    expect(confirm).toHaveBeenCalledTimes(1);
    const confirmation = confirm.mock.calls[0]?.[0] as string;
    expect(confirmation).toContain('record');
    expect(confirmation).toContain('placements');
    expect(confirmation).toContain('links');
    expect(confirmation).toContain('resources, goals, and periods are kept');
    expect(confirmation).toContain('Data Structures');

    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Commitment detail' })).toBeNull();
    });
    expect(screen.queryByRole('button', { name: /^Data Structures/ })).toBeNull();
    expect(listCommitments(dataset!.operations).items.map((item) => item.title)).toEqual([
      'Read SICP',
      'Build Blueprint',
    ]);
    expect(readGoal(dataset!.operations, 'goal_1').item.title).toBe('Learn systems');
    expect(readResource(dataset!.operations, 'resource_1').item.title).toBe('Course materials');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the commitment when the delete confirm is declined', async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const client = open();
    render(<CommitmentsScreen client={client} />);
    const panel = await openCommitment('Data Structures');

    fireEvent.click(within(panel).getByRole('button', { name: 'Delete Data Structures' }));

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(await within(panel).findByRole('heading', { name: 'Data Structures' })).toBeTruthy();
    expect(readCommitment(dataset!.operations, 'commitment_1').item.title).toBe('Data Structures');
  });

  it('rereads a stale commitment before retrying the delete', async () => {
    const confirm = vi.fn(() => true);
    vi.stubGlobal('confirm', confirm);
    const client = open();
    render(<CommitmentsScreen client={client} />);
    const panel = await openCommitment('Data Structures');

    const current = readCommitment(dataset!.operations, 'commitment_1');
    const changed = dataset!.operations.applyChanges({
      read_tokens: [current.read_token],
      changes: [{ op: 'update_commitment', id: 'commitment_1', data: { workload: 'light' } }],
    });
    expect(changed.applied).toBe(true);

    fireEvent.click(within(panel).getByRole('button', { name: 'Delete Data Structures' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('changed since it was read');
    expect(readCommitment(dataset!.operations, 'commitment_1').item.title).toBe('Data Structures');

    fireEvent.click(within(panel).getByRole('button', { name: 'Delete Data Structures' }));
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Commitment detail' })).toBeNull();
    });
    expect(
      listCommitments(dataset!.operations).items.some(
        (commitment) => commitment.title === 'Data Structures',
      ),
    ).toBe(false);
  });
});
