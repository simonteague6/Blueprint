// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Operations } from '../src/operations/types.js';
import type { PeriodsClient } from '../src/ui/periods/client.js';
import { PeriodEditor } from '../src/ui/periods/PeriodEditor.js';
import { PeriodsScreen } from '../src/ui/periods/PeriodsScreen.js';
import { openTestDataset, type TestDataset } from './harness.js';
import { listPeriods, readPeriod } from './helpers.js';

/** The screen client over the real operations layer, not a modelled fake domain. */
function realClient(operations: Operations): PeriodsClient {
  return {
    async listPeriods(request) {
      return operations.listPeriods(request);
    },
    async getPeriod(id) {
      return operations.getPeriod(id);
    },
    async applyChanges(request) {
      return operations.applyChanges(request);
    },
  };
}

function seed(operations: Operations, changes: unknown[]) {
  const result = operations.applyChanges({ read_tokens: [], changes });
  if (!result.applied) throw new Error(JSON.stringify(result.errors));
  return result;
}

function seedFall(operations: Operations) {
  return seed(operations, [
    {
      op: 'create_period',
      ref: 'fall',
      data: {
        name: 'Fall 2026',
        start_date: '2026-08-24',
        end_date: '2026-12-11',
        university: true,
      },
    },
    {
      op: 'create_commitment',
      data: {
        title: 'Data Structures',
        type: 'university_course',
        credits: 3,
        period_ids: [{ ref: 'fall' }],
      },
    },
    {
      op: 'create_commitment',
      data: { title: 'Write CLI notes', type: 'project', period_ids: [{ ref: 'fall' }] },
    },
  ]);
}

function fillPeriod(values: { name?: string; start?: string; end?: string; university?: boolean }) {
  if (values.name !== undefined) {
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: values.name } });
  }
  if (values.start !== undefined) {
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: values.start } });
  }
  if (values.end !== undefined) {
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: values.end } });
  }
  if (values.university !== undefined) {
    const check = screen.getByLabelText('University period') as HTMLInputElement;
    if (check.checked !== values.university) fireEvent.click(check);
  }
}

describe('periods screen', () => {
  let dataset: TestDataset | undefined;

  afterEach(() => {
    cleanup();
    dataset?.remove();
    dataset = undefined;
  });

  function open(extra: unknown[] = []) {
    dataset = openTestDataset();
    seedFall(dataset.operations);
    if (extra.length > 0) seed(dataset.operations, extra);
    render(<PeriodsScreen client={realClient(dataset.operations)} />);
    return dataset;
  }

  it('shows each period as a card with a readable date range and its commitments', async () => {
    open();

    const cards = await screen.findByRole('list', { name: 'Period cards' });
    expect(within(cards).getAllByRole('article')).toHaveLength(1);
    const card = within(cards).getByRole('article', { name: 'Fall 2026' });
    expect(within(card).getByText('August 24th 2026 to December 11th 2026')).toBeTruthy();
    expect(screen.queryByText('2026-08-24')).toBeNull();
    expect(within(card).getByText('University period')).toBeTruthy();
    expect(within(card).getByText('2 commitments')).toBeTruthy();

    const list = within(card).getByRole('list', { name: 'Commitments' });
    expect(within(list).getByText('Data Structures')).toBeTruthy();
    expect(within(list).getByText('University course')).toBeTruthy();
    expect(within(list).getByText('Write CLI notes')).toBeTruthy();
    expect(within(list).getByText('Project')).toBeTruthy();
  });

  it('counts a single commitment and says when a period has none', async () => {
    open([
      {
        op: 'create_period',
        ref: 'empty',
        data: { name: 'Spring 2027', start_date: '2027-01-11', end_date: '2027-05-07' },
      },
      {
        op: 'create_period',
        ref: 'single',
        data: { name: 'Summer 2027', start_date: '2027-06-01', end_date: '2027-08-01' },
      },
      {
        op: 'create_commitment',
        data: { title: 'Read a book', type: 'reading', period_ids: [{ ref: 'single' }] },
      },
    ]);

    const empty = await screen.findByRole('article', { name: 'Spring 2027' });
    expect(within(empty).getByText('No commitments')).toBeTruthy();
    expect(within(empty).queryByRole('list', { name: 'Commitments' })).toBeNull();

    const single = screen.getByRole('article', { name: 'Summer 2027' });
    expect(within(single).getByText('1 commitment')).toBeTruthy();
    expect(within(single).getByText('Read a book')).toBeTruthy();
    expect(within(single).getByText('Reading')).toBeTruthy();
  });

  it('creates a period with both dates and the university marking', async () => {
    const test = open();

    expect(await screen.findByText('Fall 2026')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'New period' }));
    fillPeriod({
      name: 'Spring 2027',
      start: '2027-01-11',
      end: '2027-05-07',
      university: true,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Spring 2027')).toBeTruthy();
    expect(screen.queryByLabelText('Name')).toBeNull();
    expect(listPeriods(test.operations).items).toContainEqual({
      id: 'period_2',
      name: 'Spring 2027',
      start_date: '2027-01-11',
      end_date: '2027-05-07',
      university: true,
    });
    expect(readPeriod(test.operations, 'period_2').item).toMatchObject({
      name: 'Spring 2027',
      start_date: '2027-01-11',
      end_date: '2027-05-07',
      university: true,
    });
  });

  it('edits name, dates, and marking while keeping every placement', async () => {
    const test = open();

    expect(await screen.findByText('Fall 2026')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Fall 2026' }));

    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Fall 2026');
    expect((screen.getByLabelText('Start date') as HTMLInputElement).value).toBe('2026-08-24');
    expect((screen.getByLabelText('End date') as HTMLInputElement).value).toBe('2026-12-11');

    fillPeriod({
      name: 'Autumn 2026',
      start: '2026-09-01',
      end: '2026-12-18',
      university: false,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Autumn 2026')).toBeTruthy();
    expect(screen.queryByText('Fall 2026')).toBeNull();
    expect(screen.queryByText('University period')).toBeNull();
    expect(screen.queryByLabelText('Name')).toBeNull();

    const period = readPeriod(test.operations, 'period_1').item;
    expect(period).toMatchObject({
      id: 'period_1',
      name: 'Autumn 2026',
      start_date: '2026-09-01',
      end_date: '2026-12-18',
      university: false,
    });
    expect(period.commitments.map((commitment) => commitment.title)).toEqual([
      'Data Structures',
      'Write CLI notes',
    ]);

    for (const id of ['commitment_1', 'commitment_2']) {
      const commitment = test.operations.getCommitment(id);
      if ('error' in commitment) throw new Error(commitment.error.message);
      expect(commitment.item.periods).toEqual([{ id: 'period_1', name: 'Autumn 2026' }]);
    }
  });

  it('bounces a duplicate name at the name field and keeps the stored casing', async () => {
    const test = open();

    expect(await screen.findByText('Fall 2026')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'New period' }));
    fillPeriod({ name: 'fall 2026', start: '2027-01-11', end: '2027-05-07' });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const name = screen.getByLabelText('Name');
    expect(
      (await screen.findByText('A period named "fall 2026" already exists.')).textContent,
    ).toBe('A period named "fall 2026" already exists.');
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(name.getAttribute('aria-describedby')!)).toBeTruthy();
    expect((name as HTMLInputElement).value).toBe('fall 2026');

    expect(listPeriods(test.operations).items).toEqual([
      {
        id: 'period_1',
        name: 'Fall 2026',
        start_date: '2026-08-24',
        end_date: '2026-12-11',
        university: true,
      },
    ]);
    expect(screen.getByText('Fall 2026')).toBeTruthy();
  });

  it('bounces an end date before the start date at the end-date field', async () => {
    const test = open();

    expect(await screen.findByText('Fall 2026')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'New period' }));
    fillPeriod({ name: 'Spring 2027', start: '2027-05-01', end: '2027-04-01' });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const end = screen.getByLabelText('End date');
    expect(await screen.findByText('end_date must not be before start_date')).toBeTruthy();
    expect(end.getAttribute('aria-invalid')).toBe('true');
    expect((end as HTMLInputElement).value).toBe('2027-04-01');
    expect(listPeriods(test.operations).items).toHaveLength(1);
  });

  it('discards drafts on Cancel, Close, and Escape', async () => {
    const test = open();

    expect(await screen.findByText('Fall 2026')).toBeTruthy();
    const original = () => {
      expect(screen.queryByLabelText('Name')).toBeNull();
      expect(screen.getByText('Fall 2026')).toBeTruthy();
      expect(listPeriods(test.operations).items).toEqual([
        {
          id: 'period_1',
          name: 'Fall 2026',
          start_date: '2026-08-24',
          end_date: '2026-12-11',
          university: true,
        },
      ]);
    };

    fireEvent.click(screen.getByRole('button', { name: 'Edit Fall 2026' }));
    fillPeriod({ name: 'Discarded edit' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    original();

    fireEvent.click(screen.getByRole('button', { name: 'Edit Fall 2026' }));
    fillPeriod({ name: 'Discarded close' });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    original();

    fireEvent.click(screen.getByRole('button', { name: 'Edit Fall 2026' }));
    fillPeriod({ name: 'Discarded escape' });
    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Escape' });
    original();

    fireEvent.click(screen.getByRole('button', { name: 'New period' }));
    fillPeriod({ name: 'Discarded create', start: '2027-01-01', end: '2027-02-01' });
    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Escape' });
    original();
    expect(screen.getByRole('button', { name: 'New period' })).toBeTruthy();
  });

  it('ignores Escape while a save is busy', async () => {
    let finish: (() => void) | undefined;
    const onSave = vi.fn(
      () =>
        new Promise<undefined>((resolve) => {
          finish = () => resolve(undefined);
        }),
    );
    const onClose = vi.fn();
    render(
      <PeriodEditor
        initial={{
          name: 'Fall 2026',
          start_date: '2026-08-24',
          end_date: '2026-12-11',
          university: true,
        }}
        onSave={onSave}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();

    finish?.();
    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(
        false,
      );
    });
    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
