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

  it('shows one quiet line when the dataset has no goals', async () => {
    const client = createFakeGoalsClient([]);
    const { container } = render(<GoalsScreen client={client} />);

    expect(await screen.findByText('No goals yet')).toBeTruthy();
    expect(container.querySelector('.goal-sheet-list')).toBeNull();
    expect(client.calls[0]).toEqual({ method: 'listGoals', request: {} });
  });
});
