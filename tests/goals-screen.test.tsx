// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { GoalFields, GoalItem } from '../src/operations/types.js';
import { GoalsScreen } from '../src/ui/goals/GoalsScreen.js';
import { createFakeGoalsClient } from './fixtures/goals-client.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const FIELD_LABELS: Record<keyof GoalFields, string> = {
  title: 'Title',
  specific: 'Specific outcome',
  measurable: 'Measurable success',
  achievable: 'Achievable scope',
  relevant: 'Relevance',
  target_timeframe: 'Target timeframe',
};

const newGoal: GoalFields = {
  title: 'Build a production backend',
  specific: 'Ship a REST API with auth and a database',
  measurable: 'It serves a deployed app I built end to end',
  achievable: 'Evenings and weekends this term',
  relevant: 'Backend roles are the direction I am testing',
  target_timeframe: 'By the end of spring term',
};

const backendGoal: GoalItem = {
  id: 'goal_1',
  title: 'Ship the backend',
  specific: 'Build and deploy the persistence layer.',
  measurable: 'The API serves reads from the dataset file.',
  achievable: 'One focused month of evenings.',
  relevant: 'It unblocks every screen in Blueprint.',
  target_timeframe: 'By the end of February.',
  commitments: [
    {
      id: 'commitment_1',
      title: 'Data Structures',
      type: 'university_course',
      course_code: 'CS 2124',
      state: 'active',
    },
  ],
};

const readingGoal: GoalItem = {
  id: 'goal_2',
  title: 'Read deeply',
  specific: 'Finish two systems books.',
  measurable: 'Notes written for each chapter.',
  achievable: 'Thirty minutes each morning.',
  relevant: 'It grounds the architecture work.',
  target_timeframe: 'By the summer.',
  commitments: [],
};

function goalToggle(title: string) {
  return screen.getByRole('button', { name: new RegExp(`^${title}`) });
}

function editButton(title: string) {
  return screen.getByRole('button', { name: `Edit ${title}` });
}

function fillFields(values: Partial<GoalFields>) {
  for (const [field, value] of Object.entries(values) as Array<[keyof GoalFields, string]>) {
    fireEvent.change(screen.getByLabelText(FIELD_LABELS[field]), { target: { value } });
  }
}

function addGoal() {
  fireEvent.click(screen.getByRole('button', { name: 'Add goal' }));
}

describe('goals screen', () => {
  it('starts with the first sheet expanded and the rest collapsed', async () => {
    const client = createFakeGoalsClient([backendGoal, readingGoal]);
    render(<GoalsScreen client={client} />);

    expect(await screen.findByText('Ship the backend')).toBeTruthy();

    expect(goalToggle('Ship the backend').getAttribute('aria-expanded')).toBe('true');
    expect(goalToggle('Read deeply').getAttribute('aria-expanded')).toBe('false');

    expect(screen.getByText('Specific outcome')).toBeTruthy();
    expect(screen.queryAllByText('Specific outcome')).toHaveLength(1);

    expect(screen.getByText('By the summer.')).toBeTruthy();
    expect(screen.getByText('Notes written for each chapter.')).toBeTruthy();
    expect(screen.queryByText('Finish two systems books.')).toBeNull();
    expect(screen.getByText('No commitments linked yet.')).toBeTruthy();
  });

  it('expands and collapses any sheet while keeping the collapsed essentials', async () => {
    const client = createFakeGoalsClient([backendGoal, readingGoal]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    fireEvent.click(goalToggle('Read deeply'));
    expect(goalToggle('Read deeply').getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Finish two systems books.')).toBeTruthy();
    expect(screen.queryAllByText('Specific outcome')).toHaveLength(2);

    fireEvent.click(goalToggle('Ship the backend'));
    expect(goalToggle('Ship the backend').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Build and deploy the persistence layer.')).toBeNull();
    expect(screen.queryAllByText('Specific outcome')).toHaveLength(1);

    expect(screen.getByText('Ship the backend')).toBeTruthy();
    expect(screen.getByText('By the end of February.')).toBeTruthy();
    expect(screen.getByText('The API serves reads from the dataset file.')).toBeTruthy();

    fireEvent.click(goalToggle('Ship the backend'));
    expect(screen.getByText('Build and deploy the persistence layer.')).toBeTruthy();
    expect(screen.getAllByText('Target timeframe')).toHaveLength(2);
  });

  it('shows each linked commitment with its title, type or code, and state', async () => {
    const client = createFakeGoalsClient([backendGoal]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    const chip = screen.getByRole('button', { name: /Data Structures/ });
    expect(chip.textContent).toContain('Data Structures');
    expect(chip.textContent).toContain('CS 2124');
    expect(chip.textContent).toContain('Active');

    const plain = createFakeGoalsClient([
      {
        ...backendGoal,
        commitments: [
          {
            id: 'commitment_2',
            title: 'Read SICP',
            type: 'reading',
            course_code: null,
            state: 'planned',
          },
        ],
      },
    ]);
    cleanup();
    render(<GoalsScreen client={plain} />);
    const plainChip = await screen.findByRole('button', { name: /Read SICP/ });
    expect(plainChip.textContent).toContain('Reading');
    expect(plainChip.textContent).toContain('Planned');
  });

  it('calls the selection seam with the linked commitment', async () => {
    const client = createFakeGoalsClient([backendGoal]);
    const onSelectCommitment = vi.fn();
    render(<GoalsScreen client={client} onSelectCommitment={onSelectCommitment} />);
    await screen.findByText('Ship the backend');

    const chip = screen.getByRole('button', { name: /Data Structures/ });
    fireEvent.click(chip);

    expect(onSelectCommitment).toHaveBeenCalledWith(backendGoal.commitments[0]);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
  });

  it('reports the goal a new commitment should start from', async () => {
    const client = createFakeGoalsClient([backendGoal, readingGoal]);
    const onNewCommitment = vi.fn();
    render(<GoalsScreen client={client} onNewCommitment={onNewCommitment} />);
    await screen.findByText('Ship the backend');

    fireEvent.click(screen.getByRole('button', { name: 'New commitment for this goal' }));

    expect(onNewCommitment).toHaveBeenCalledWith(backendGoal);
  });

  it('offers Add direction when unset and saves the text', async () => {
    const client = createFakeGoalsClient([backendGoal], null);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    expect(screen.getByRole('button', { name: 'Add direction' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Career direction' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Add direction' }));
    const textarea = screen.getByRole('textbox', {
      name: 'Career direction',
    }) as HTMLTextAreaElement;
    expect(textarea.value).toBe('');
    expect(textarea.getAttribute('maxlength')).toBe('1000');

    fireEvent.change(textarea, {
      target: { value: '  Backend engineering.\nSystems too.  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save career direction' }));

    expect(await screen.findByText('Backend engineering. Systems too.')).toBeTruthy();
    expect(client.direction).toBe('Backend engineering.\nSystems too.');
    expect(screen.queryByRole('textbox', { name: 'Career direction' })).toBeNull();
  });

  it('shows the saved direction above the stack and edits it in place', async () => {
    const client = createFakeGoalsClient([backendGoal], 'Backend engineering.\nSystems work too.');
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    const block = screen.getByRole('region', { name: 'Career direction' });
    const list = screen
      .getAllByRole('list')
      .find((item) => item.textContent?.includes('Ship the backend'));
    if (!list) throw new Error('The goal stack did not render.');
    expect(block.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(block.textContent).toContain('Systems work too.');

    fireEvent.click(screen.getByRole('button', { name: 'Edit career direction' }));
    const textarea = screen.getByRole('textbox', {
      name: 'Career direction',
    }) as HTMLTextAreaElement;
    expect(textarea.value).toBe('Backend engineering.\nSystems work too.');
    expect(textarea.tagName).toBe('TEXTAREA');

    fireEvent.change(textarea, {
      target: { value: 'Security Engineering.\nBackend internals.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save career direction' }));

    expect(await screen.findByText('Security Engineering. Backend internals.')).toBeTruthy();
    expect(client.direction).toBe('Security Engineering.\nBackend internals.');
  });

  it('shows a saved direction without reloading and reads it once per save', async () => {
    const client = createFakeGoalsClient([backendGoal], 'Backend engineering.');
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    const directionReads = client.calls.filter(
      (call) => call.method === 'getCareerDirection',
    ).length;
    expect(directionReads).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: 'Edit career direction' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Career direction' }), {
      target: { value: 'Platform engineering.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save career direction' }));

    expect(await screen.findByText('Platform engineering.')).toBeTruthy();
    expect(client.direction).toBe('Platform engineering.');
    expect(screen.queryByRole('textbox', { name: 'Career direction' })).toBeNull();
    expect(client.calls.filter((call) => call.method === 'getCareerDirection')).toHaveLength(
      directionReads + 1,
    );
    expect(client.calls.filter((call) => call.method === 'listGoals')).toHaveLength(1);
    expect(client.calls.filter((call) => call.method === 'getGoal')).toHaveLength(1);
  });

  it('clears the direction by saving text that trims to empty', async () => {
    const client = createFakeGoalsClient([backendGoal], 'Backend engineering.');
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    fireEvent.click(screen.getByRole('button', { name: 'Edit career direction' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Career direction' }), {
      target: { value: '  \n  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save career direction' }));

    expect(await screen.findByRole('button', { name: 'Add direction' })).toBeTruthy();
    expect(client.direction).toBeNull();
  });

  it('shows the counter only within 20 characters of the limit', async () => {
    const client = createFakeGoalsClient([], null);
    render(<GoalsScreen client={client} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add direction' }));
    const textarea = screen.getByRole('textbox', { name: 'Career direction' });

    fireEvent.change(textarea, { target: { value: 'a'.repeat(979) } });
    expect(screen.queryByText('979/1000')).toBeNull();

    fireEvent.change(textarea, { target: { value: 'a'.repeat(980) } });
    expect(screen.getByText('980/1000')).toBeTruthy();

    fireEvent.change(textarea, { target: { value: 'a'.repeat(1000) } });
    expect(screen.getByText('1000/1000')).toBeTruthy();
  });

  it('cancels without writing the edit', async () => {
    const client = createFakeGoalsClient([], 'Backend engineering.');
    render(<GoalsScreen client={client} />);
    await screen.findByText('Backend engineering.');

    fireEvent.click(screen.getByRole('button', { name: 'Edit career direction' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Career direction' }), {
      target: { value: 'Discarded draft.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByText('Backend engineering.')).toBeTruthy();
    expect(client.direction).toBe('Backend engineering.');
    expect(client.calls.some((call) => call.method === 'applyChanges')).toBe(false);
  });

  it('keeps the draft open and shows a refused save', async () => {
    const client = createFakeGoalsClient([], 'Backend engineering.');
    client.refuseWrite = 'Read the career direction before changing it.';
    render(<GoalsScreen client={client} />);
    await screen.findByText('Backend engineering.');

    fireEvent.click(screen.getByRole('button', { name: 'Edit career direction' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Career direction' }), {
      target: { value: 'New direction.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save career direction' }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Read the career direction before changing it.',
    );
    expect(
      (screen.getByRole('textbox', { name: 'Career direction' }) as HTMLTextAreaElement).value,
    ).toBe('New direction.');
    expect(client.direction).toBe('Backend engineering.');

    client.refuseWrite = undefined;
    fireEvent.click(screen.getByRole('button', { name: 'Save career direction' }));
    expect(await screen.findByText('New direction.')).toBeTruthy();
    expect(client.direction).toBe('New direction.');
  });

  it('shows one quiet line when the dataset has no goals', async () => {
    const client = createFakeGoalsClient([]);
    render(<GoalsScreen client={client} />);

    expect(await screen.findByText('No goals yet')).toBeTruthy();
    expect(screen.queryByLabelText('Title')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add goal' })).toBeTruthy();
    expect(client.calls[0]).toEqual({ method: 'listGoals', request: {} });
  });

  it('opens a blank create dialog with labels only', async () => {
    const client = createFakeGoalsClient([backendGoal]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    expect(screen.queryByLabelText('Title')).toBeNull();
    addGoal();

    for (const label of Object.values(FIELD_LABELS)) {
      const input = screen.getByLabelText(label) as HTMLInputElement;
      expect(input.value).toBe('');
    }
    expect(screen.queryByText('140')).toBeNull();
    expect(screen.queryByText('280')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('keeps the expanded sheet in place while adding a goal and discards on Escape', async () => {
    const client = createFakeGoalsClient([backendGoal]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    addGoal();
    expect(screen.getByRole('dialog', { name: 'Add goal' })).toBeTruthy();
    fillFields({ title: 'Learn to sail' });
    fireEvent.keyDown(screen.getByLabelText('Title'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(goalToggle('Ship the backend').getAttribute('aria-expanded')).toBe('true');
    expect(client.goals).toHaveLength(1);
  });

  it('opens the shared edit form prefilled from the expanded sheet', async () => {
    const client = createFakeGoalsClient([backendGoal]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    fireEvent.click(editButton('Ship the backend'));

    for (const [field, label] of Object.entries(FIELD_LABELS) as Array<
      [keyof GoalFields, string]
    >) {
      expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe(backendGoal[field]);
    }
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('creates a goal through one shared write and adds it as a sheet', async () => {
    const client = createFakeGoalsClient([backendGoal]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    addGoal();
    fillFields({
      ...newGoal,
      title: '  Build a production backend  ',
      specific: '  Ship a REST API with auth and a database  ',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Build a production backend')).toBeTruthy();
    expect(screen.queryByLabelText('Title')).toBeNull();
    expect(client.calls.filter((call) => call.method === 'applyChanges')).toHaveLength(1);
    expect(client.goals).toHaveLength(2);
    expect(client.goals[1]).toMatchObject(newGoal);
    expect(client.goals[1]?.title).toBe('Build a production backend');
  });

  it('edits a goal, shows the changed values, and keeps the rest', async () => {
    const client = createFakeGoalsClient([backendGoal]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    fireEvent.click(editButton('Ship the backend'));
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Ship the backend v2' },
    });
    fireEvent.change(screen.getByLabelText('Specific outcome'), {
      target: { value: 'Ship the API and the database.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Ship the backend v2')).toBeTruthy();
    expect(screen.queryByLabelText('Title')).toBeNull();
    expect(screen.queryByText('Build and deploy the persistence layer.')).toBeNull();
    expect(screen.getByText('Ship the API and the database.')).toBeTruthy();
    expect(client.goals[0]).toMatchObject({
      id: 'goal_1',
      title: 'Ship the backend v2',
      specific: 'Ship the API and the database.',
      measurable: backendGoal.measurable,
      achievable: backendGoal.achievable,
      relevant: backendGoal.relevant,
      target_timeframe: backendGoal.target_timeframe,
    });
    expect(client.calls.filter((call) => call.method === 'applyChanges')).toHaveLength(1);
  });

  it('writes nothing when an edit saves unchanged fields', async () => {
    const client = createFakeGoalsClient([backendGoal]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    fireEvent.click(editButton('Ship the backend'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByLabelText('Title')).toBeNull());
    expect(screen.getByText('Build and deploy the persistence layer.')).toBeTruthy();
    expect(client.calls.some((call) => call.method === 'applyChanges')).toBe(false);
  });

  it('refuses an incomplete save with errors on exactly the failing fields', async () => {
    const client = createFakeGoalsClient([backendGoal]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    addGoal();
    fillFields({ title: 'Only a title' });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    for (const field of [
      'specific',
      'measurable',
      'achievable',
      'relevant',
      'target_timeframe',
    ] as const) {
      expect(screen.getByText(`${FIELD_LABELS[field]} is required.`)).toBeTruthy();
    }
    expect(screen.queryByText('Title is required.')).toBeNull();
    expect(client.calls.some((call) => call.method === 'applyChanges')).toBe(false);
    expect(screen.getByLabelText('Title')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByText('Title is required.')).toBeTruthy();
    expect(client.calls.some((call) => call.method === 'applyChanges')).toBe(false);
  });

  it('shows counters only within 20 characters of each bound', async () => {
    const client = createFakeGoalsClient([backendGoal]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');
    addGoal();

    const title = screen.getByLabelText('Title');
    fireEvent.change(title, { target: { value: 'x'.repeat(119) } });
    expect(screen.queryByText('119/140')).toBeNull();
    fireEvent.change(title, { target: { value: 'x'.repeat(120) } });
    expect(screen.getByText('120/140')).toBeTruthy();
    fireEvent.change(title, { target: { value: 'x'.repeat(140) } });
    expect(screen.getByText('140/140')).toBeTruthy();

    const specific = screen.getByLabelText('Specific outcome');
    fireEvent.change(specific, { target: { value: 'y'.repeat(259) } });
    expect(screen.queryByText('259/280')).toBeNull();
    fireEvent.change(specific, { target: { value: 'y'.repeat(260) } });
    expect(screen.getByText('260/280')).toBeTruthy();
    fireEvent.change(specific, { target: { value: 'y'.repeat(280) } });
    expect(screen.getByText('280/280')).toBeTruthy();
  });

  it('retries a refused edit by rereading the goal before saving again', async () => {
    const client = createFakeGoalsClient([backendGoal]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    client.refuseNextWrite({
      code: 'STALE_READ',
      message: 'This goal changed since you read it. Read it again before retrying.',
    });
    fireEvent.click(editButton('Ship the backend'));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Stale edit' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('This goal changed since you read it.');
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Stale edit');
    expect(screen.getByText('Ship the backend')).toBeTruthy();
    expect(screen.queryByText('Stale edit')).toBeNull();
    expect(client.calls.filter((call) => call.method === 'getGoal')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Stale edit')).toBeTruthy();
    expect(screen.queryByLabelText('Title')).toBeNull();
    expect(client.goals[0]?.title).toBe('Stale edit');
    expect(client.calls.filter((call) => call.method === 'getGoal')).toHaveLength(2);
    expect(client.calls.filter((call) => call.method === 'applyChanges')).toHaveLength(2);

    const methods = client.calls.map((call) => call.method);
    const refusal = methods.indexOf('applyChanges');
    const reread = methods.indexOf('getGoal', refusal + 1);
    const retry = methods.indexOf('applyChanges', reread + 1);
    expect(refusal).toBeGreaterThanOrEqual(0);
    expect(reread).toBeGreaterThan(refusal);
    expect(retry).toBeGreaterThan(reread);
  });

  it('deletes an unlinked goal after one native confirm and without a reload', async () => {
    const confirm = vi.fn(() => true);
    vi.stubGlobal('confirm', confirm);
    const client = createFakeGoalsClient([readingGoal]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Read deeply');

    fireEvent.click(screen.getByRole('button', { name: 'Delete goal' }));

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith(
      'Delete "Read deeply"? Its 0 commitment links are removed. The commitments themselves are kept.',
    );
    expect(await screen.findByText('No goals yet')).toBeTruthy();
    expect(screen.queryByText('Read deeply')).toBeNull();
    expect(client.goals).toEqual([]);
  });

  it('states the singular link effect and keeps the linked commitment', async () => {
    const confirm = vi.fn(() => true);
    vi.stubGlobal('confirm', confirm);
    const client = createFakeGoalsClient([backendGoal]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    fireEvent.click(screen.getByRole('button', { name: 'Delete goal' }));

    expect(confirm).toHaveBeenCalledWith(
      'Delete "Ship the backend"? Its 1 commitment link is removed. The commitments themselves are kept.',
    );
    expect(await screen.findByText('No goals yet')).toBeTruthy();
    expect(screen.queryByText('Ship the backend')).toBeNull();
    expect(client.goals).toEqual([]);
    expect(client.commitments).toEqual([
      {
        id: 'commitment_1',
        title: 'Data Structures',
        type: 'university_course',
        course_code: 'CS 2124',
        state: 'active',
        goal_ids: [],
      },
    ]);
  });

  it('states the plural link effect and keeps every linked commitment', async () => {
    const sharedReading = {
      id: 'commitment_2',
      title: 'Read SICP',
      type: 'reading' as const,
      course_code: null,
      state: 'planned' as const,
    };
    const backendRecord: GoalItem = {
      ...backendGoal,
      title: 'Build a production-ready backend',
      commitments: [backendGoal.commitments[0]!, sharedReading],
    };
    const readingRecord: GoalItem = {
      ...readingGoal,
      commitments: [sharedReading],
    };
    const confirm = vi.fn(() => true);
    vi.stubGlobal('confirm', confirm);
    const client = createFakeGoalsClient([backendRecord, readingRecord]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Build a production-ready backend');

    fireEvent.click(screen.getByRole('button', { name: 'Delete goal' }));

    const expected =
      'Delete "Build a production-ready backend"? Its 2 commitment links are removed. The commitments themselves are kept.';
    expect(confirm).toHaveBeenCalledWith(expected);
    await waitFor(() => expect(screen.queryByText('Build a production-ready backend')).toBeNull());
    expect(screen.getByText('Read deeply')).toBeTruthy();
    expect(client.goals.map((goal) => goal.id)).toEqual(['goal_2']);
    expect(client.commitments).toEqual([
      {
        id: 'commitment_1',
        title: 'Data Structures',
        type: 'university_course',
        course_code: 'CS 2124',
        state: 'active',
        goal_ids: [],
      },
      { ...sharedReading, goal_ids: ['goal_2'] },
    ]);
  });

  it('writes nothing when the delete confirm is cancelled', async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const client = createFakeGoalsClient([backendGoal]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    fireEvent.click(screen.getByRole('button', { name: 'Delete goal' }));

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Ship the backend')).toBeTruthy();
    expect(screen.getByText('Build and deploy the persistence layer.')).toBeTruthy();
    expect(client.calls.some((call) => call.method === 'applyChanges')).toBe(false);
    expect(client.goals).toHaveLength(1);
    expect(client.commitments[0]?.goal_ids).toEqual(['goal_1']);
  });

  it('hides the delete link while the sheet is in edit mode', async () => {
    const client = createFakeGoalsClient([backendGoal]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    fireEvent.click(editButton('Ship the backend'));

    expect(screen.queryByRole('button', { name: 'Delete goal' })).toBeNull();
  });

  it('keeps the sheet and rereads before retrying a refused delete', async () => {
    const confirm = vi.fn(() => true);
    vi.stubGlobal('confirm', confirm);
    const client = createFakeGoalsClient([backendGoal]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    client.refuseNextWrite({
      code: 'STALE_READ',
      message: 'This goal changed since you read it. Read it again before retrying.',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Delete goal' }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      'This goal changed since you read it.',
    );
    expect(screen.getByText('Ship the backend')).toBeTruthy();
    expect(client.goals).toHaveLength(1);
    expect(client.calls.filter((call) => call.method === 'getGoal')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Delete goal' }));

    expect(await screen.findByText('No goals yet')).toBeTruthy();
    expect(client.goals).toEqual([]);
    expect(client.calls.filter((call) => call.method === 'getGoal')).toHaveLength(2);
    expect(client.calls.filter((call) => call.method === 'applyChanges')).toHaveLength(2);
  });

  it('discards edit and create drafts completely on Cancel', async () => {
    const client = createFakeGoalsClient([backendGoal]);
    render(<GoalsScreen client={client} />);
    await screen.findByText('Ship the backend');

    fireEvent.click(editButton('Ship the backend'));
    fireEvent.click(goalToggle('Ship the backend'));
    expect(screen.getByLabelText('Title')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Discarded edit' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByLabelText('Title')).toBeNull();
    expect(screen.getByText('Ship the backend')).toBeTruthy();
    expect(screen.queryByText('Discarded edit')).toBeNull();

    fireEvent.click(editButton('Ship the backend'));
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Ship the backend');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    addGoal();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Discarded create' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByText('Discarded create')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add goal' })).toBeTruthy();
    expect(client.calls.some((call) => call.method === 'applyChanges')).toBe(false);
  });
});
