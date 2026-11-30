// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import type { ApplyChangesRequest } from '../src/operations/operations.js';
import type { Operations } from '../src/operations/types.js';
import { fixedToday } from '../src/shared/today.js';
import { CommitmentsScreen } from '../src/ui/commitments/CommitmentsScreen.js';
import type { CommitmentsClient } from '../src/ui/commitments/client.js';
import { readCommitment } from './helpers.js';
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
        op: 'create_commitment',
        data: {
          title: 'Data Structures',
          type: 'university_course',
          workload: 'medium',
          course_code: 'CS 2124',
          credits: 3,
          period_ids: [{ ref: 'fall' }, { ref: 'winter' }],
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
        data: { title: 'Build Blueprint', type: 'project', workload: 'heavy' },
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

  async function openCommitment(title: string) {
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${title}`) }));
    const panel = await screen.findByRole('region', { name: 'Commitment detail' });
    await within(panel).findByRole('heading', { name: title });
    return panel;
  }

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
    expect(within(panel).queryByRole('button', { name: /edit|save|cancel/i })).toBeNull();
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
});
