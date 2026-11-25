// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { GoalItem } from '../src/operations/types.js';
import { GoalsScreen } from '../src/ui/goals/GoalsScreen.js';
import { createFakeGoalsClient } from './fixtures/goals-client.js';

afterEach(cleanup);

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
  return screen.getByRole('button', { name: new RegExp(title) });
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

  it('offers Add direction when unset and saves with current evidence', async () => {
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

    const write = client.calls.find((call) => call.method === 'applyChanges');
    expect(write?.request).toMatchObject({
      changes: [
        {
          op: 'set_career_direction',
          data: { text: 'Backend engineering.\nSystems too.' },
        },
      ],
    });
    expect(write?.request).toHaveProperty('read_tokens', [expect.any(String)]);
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
    const write = client.calls.find((call) => call.method === 'applyChanges');
    expect(write?.request).toMatchObject({
      changes: [{ op: 'set_career_direction', data: { text: null } }],
    });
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
    const { container } = render(<GoalsScreen client={client} />);

    expect(await screen.findByText('No goals yet')).toBeTruthy();
    expect(container.querySelector('.goal-sheet-list')).toBeNull();
    expect(client.calls[0]).toEqual({ method: 'listGoals', request: {} });
  });
});
