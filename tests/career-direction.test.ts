import { afterEach, describe, expect, it } from 'vite-plus/test';
import type { ApplyChangesRequest } from '../src/operations/operations.js';
import { openTestDataset, type TestDataset } from './harness.js';
import { readCareerDirection } from './helpers.js';

describe('career direction', () => {
  let dataset: TestDataset | undefined;

  afterEach(() => {
    dataset?.remove();
    dataset = undefined;
  });

  it('returns the singleton with null text and a signed read token on a fresh dataset', () => {
    dataset = openTestDataset();

    const result = dataset.operations.getCareerDirection();

    expect(result).toEqual({
      item: { id: 'career_direction', text: null },
      read_token: expect.any(String),
    });
  });

  it('sets the text when the current read token covers the record', () => {
    dataset = openTestDataset();
    const read = readCareerDirection(dataset.operations);

    const result = dataset.operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'set_career_direction', data: { text: 'Backend and systems engineering.' } }],
    });

    expect(result).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'career_direction' }],
    });
    expect(readCareerDirection(dataset.operations).item).toEqual({
      id: 'career_direction',
      text: 'Backend and systems engineering.',
    });
  });

  it('requires covering evidence even when setting previously unset text', () => {
    dataset = openTestDataset();
    readCareerDirection(dataset.operations);

    const result = dataset.operations.applyChanges({
      read_tokens: [],
      changes: [{ op: 'set_career_direction', data: { text: 'Backend.' } }],
    });

    expect(result).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the career direction before changing it.',
        },
      ],
    });
    expect(result).not.toHaveProperty('read_token');
    expect(readCareerDirection(dataset.operations).item.text).toBeNull();
  });

  it('clears the text with null', () => {
    dataset = openTestDataset();
    let read = readCareerDirection(dataset.operations);
    dataset.operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'set_career_direction', data: { text: 'Temporary' } }],
    });

    read = readCareerDirection(dataset.operations);
    const result = dataset.operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'set_career_direction', data: { text: null } }],
    });

    expect(result.applied).toBe(true);
    expect(readCareerDirection(dataset.operations).item.text).toBeNull();
  });

  it('keeps newlines in career direction text', () => {
    dataset = openTestDataset();
    const read = readCareerDirection(dataset.operations);
    const text = 'Backend and systems engineering.\nAlso interested in compilers.';

    dataset.operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'set_career_direction', data: { text } }],
    });

    expect(readCareerDirection(dataset.operations).item.text).toBe(text);
  });

  it('bounces a stale token with STALE_READ and saves nothing', () => {
    dataset = openTestDataset();
    const firstRead = readCareerDirection(dataset.operations);
    dataset.operations.applyChanges({
      read_tokens: [firstRead.read_token],
      changes: [{ op: 'set_career_direction', data: { text: 'First' } }],
    });

    const stale = dataset.operations.applyChanges({
      read_tokens: [firstRead.read_token],
      changes: [{ op: 'set_career_direction', data: { text: 'Second' } }],
    });

    expect(stale).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'STALE_READ',
          message: 'The career direction changed since it was read. Read it again before retrying.',
        },
      ],
    });
    expect(stale).not.toHaveProperty('read_token');
    expect(readCareerDirection(dataset.operations).item.text).toBe('First');
  });

  it('accepts the fresh token after a stale write', () => {
    dataset = openTestDataset();
    const firstRead = readCareerDirection(dataset.operations);
    dataset.operations.applyChanges({
      read_tokens: [firstRead.read_token],
      changes: [{ op: 'set_career_direction', data: { text: 'First' } }],
    });

    const freshRead = readCareerDirection(dataset.operations);
    const result = dataset.operations.applyChanges({
      read_tokens: [freshRead.read_token],
      changes: [{ op: 'set_career_direction', data: { text: 'Second' } }],
    });

    expect(result.applied).toBe(true);
    expect(readCareerDirection(dataset.operations).item.text).toBe('Second');
  });

  it.each([
    ['malformed', () => 'not-a-token'],
    ['empty', () => ''],
  ])('bounces a %s token with READ_REQUIRED', (_name, token) => {
    dataset = openTestDataset();
    readCareerDirection(dataset.operations);

    const result = dataset.operations.applyChanges({
      read_tokens: [token()],
      changes: [{ op: 'set_career_direction', data: { text: 'Backend.' } }],
    });

    expect(result).toMatchObject({
      applied: false,
      errors: [{ change_index: null, code: 'READ_REQUIRED' }],
    });
    expect(result).not.toHaveProperty('read_token');
    expect(readCareerDirection(dataset.operations).item.text).toBeNull();
  });

  it('rejects a token signed for a different dataset', () => {
    dataset = openTestDataset();
    const other = openTestDataset();
    try {
      const otherRead = readCareerDirection(other.operations);

      const result = dataset.operations.applyChanges({
        read_tokens: [otherRead.read_token],
        changes: [{ op: 'set_career_direction', data: { text: 'Backend.' } }],
      });

      expect(result).toMatchObject({
        applied: false,
        errors: [{ change_index: null, code: 'READ_REQUIRED' }],
      });
    } finally {
      other.remove();
    }
  });

  it('rejects text over 1000 characters with VALIDATION_ERROR', () => {
    dataset = openTestDataset();
    const read = readCareerDirection(dataset.operations);

    const result = dataset.operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'set_career_direction', data: { text: 'x'.repeat(1001) } }],
    });

    expect(result).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'VALIDATION_ERROR',
          message: 'text must be at most 1000 characters',
        },
      ],
    });
    expect(readCareerDirection(dataset.operations).item.text).toBeNull();
  });

  it('saves nothing when any change in the batch is invalid', () => {
    dataset = openTestDataset();
    const read = readCareerDirection(dataset.operations);

    const result = dataset.operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [
        { op: 'set_career_direction', data: { text: 'Would have saved.' } },
        { op: 'create_unknown', data: { title: 'Not an operation' } },
      ],
    });

    expect(result).toEqual({
      applied: false,
      errors: [
        {
          change_index: 1,
          code: 'VALIDATION_ERROR',
          message: 'Unknown operation "create_unknown".',
        },
      ],
    });
    expect(readCareerDirection(dataset.operations).item.text).toBeNull();
  });

  it('rejects unknown fields instead of ignoring them', () => {
    dataset = openTestDataset();
    const read = readCareerDirection(dataset.operations);

    const result = dataset.operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'set_career_direction', data: { text: 'Backend.', revision: 3 } }],
    });

    expect(result).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
    });
  });

  it('reports a call-wide change_index of null for a malformed request', () => {
    dataset = openTestDataset();

    expect(
      dataset.operations.applyChanges({
        read_tokens: 'nope',
        changes: [],
      } as unknown as ApplyChangesRequest),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: null,
          code: 'VALIDATION_ERROR',
          message: 'read_tokens must be an array of read-token strings.',
        },
      ],
    });

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: null,
          code: 'VALIDATION_ERROR',
          message: 'changes must be a non-empty array.',
        },
      ],
    });
  });

  it('unions tokens even when an older token is mixed in', () => {
    dataset = openTestDataset();
    const firstRead = readCareerDirection(dataset.operations);
    dataset.operations.applyChanges({
      read_tokens: [firstRead.read_token],
      changes: [{ op: 'set_career_direction', data: { text: 'First' } }],
    });

    const freshRead = readCareerDirection(dataset.operations);
    const result = dataset.operations.applyChanges({
      read_tokens: [firstRead.read_token, freshRead.read_token],
      changes: [{ op: 'set_career_direction', data: { text: 'Second' } }],
    });

    expect(result.applied).toBe(true);
    expect(readCareerDirection(dataset.operations).item.text).toBe('Second');
  });

  it('unions multiple tokens and applies repeated sets in request order', () => {
    dataset = openTestDataset();
    const read = readCareerDirection(dataset.operations);

    const result = dataset.operations.applyChanges({
      read_tokens: [read.read_token, ''],
      changes: [
        { op: 'set_career_direction', data: { text: 'First' } },
        { op: 'set_career_direction', data: { text: 'Second' } },
      ],
    });

    expect(result).toMatchObject({
      applied: false,
      errors: [{ change_index: null, code: 'READ_REQUIRED' }],
    });

    const applied = dataset.operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [
        { op: 'set_career_direction', data: { text: 'First' } },
        { op: 'set_career_direction', data: { text: 'Second' } },
      ],
    });

    expect(applied).toEqual({
      applied: true,
      results: [
        { change_index: 0, id: 'career_direction' },
        { change_index: 1, id: 'career_direction' },
      ],
    });
    expect(readCareerDirection(dataset.operations).item.text).toBe('Second');
  });
});
