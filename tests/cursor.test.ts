import { describe, expect, it } from 'vite-plus/test';
import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT, paginate } from '../src/operations/cursor.js';

function rows(count: number, from = 1) {
  return Array.from({ length: count }, (_, index) => ({ id: from + index }));
}

function pageIds(page: { items: Array<{ id: number }> }) {
  return page.items.map((item) => item.id);
}

describe('keyset cursor engine', () => {
  it('returns an empty page with no cursor for an empty result set', () => {
    expect(paginate([], { collection: 'goal', query: {} })).toEqual({
      items: [],
      next_cursor: null,
    });
  });

  it(`defaults to ${DEFAULT_PAGE_LIMIT} records and continues from the last shown ID`, () => {
    const all = rows(60);

    const first = paginate(all, { collection: 'goal', query: {} });
    if ('error' in first) throw new Error(first.error.message);

    expect(pageIds(first)).toEqual(rows(DEFAULT_PAGE_LIMIT).map((row) => row.id));
    expect(first.next_cursor).toEqual(expect.any(String));

    const second = paginate(all, {
      collection: 'goal',
      query: {},
      cursor: first.next_cursor,
    });
    if ('error' in second) throw new Error(second.error.message);

    expect(pageIds(second)).toEqual(rows(10, DEFAULT_PAGE_LIMIT + 1).map((row) => row.id));
    expect(second.next_cursor).toBeNull();
  });

  it(`returns at most ${MAX_PAGE_LIMIT} records for a requested limit`, () => {
    const page = paginate(rows(150), { collection: 'goal', query: {}, limit: MAX_PAGE_LIMIT });
    if ('error' in page) throw new Error(page.error.message);

    expect(page.items).toHaveLength(MAX_PAGE_LIMIT);
    expect(page.next_cursor).toEqual(expect.any(String));
  });

  it.each([0, -1, 1.5, MAX_PAGE_LIMIT + 1])(
    'rejects an invalid limit of %s with VALIDATION_ERROR',
    (limit) => {
      expect(paginate(rows(3), { collection: 'goal', query: {}, limit })).toEqual({
        error: {
          code: 'VALIDATION_ERROR',
          message: `limit must be an integer from 1 to ${MAX_PAGE_LIMIT}.`,
        },
      });
    },
  );

  it('pages in ID order regardless of row order', () => {
    const shuffled = [{ id: 3 }, { id: 1 }, { id: 2 }];

    const page = paginate(shuffled, { collection: 'goal', query: {} });
    if ('error' in page) throw new Error(page.error.message);

    expect(pageIds(page)).toEqual([1, 2, 3]);
    expect(page.next_cursor).toBeNull();
  });

  it('neither duplicates nor drops records inserted mid-scroll', () => {
    const all = rows(4);

    const first = paginate(all, { collection: 'goal', query: {}, limit: 2 });
    if ('error' in first) throw new Error(first.error.message);
    expect(pageIds(first)).toEqual([1, 2]);

    all.push({ id: 5 });

    const second = paginate(all, {
      collection: 'goal',
      query: {},
      limit: 2,
      cursor: first.next_cursor,
    });
    if ('error' in second) throw new Error(second.error.message);
    expect(pageIds(second)).toEqual([3, 4]);

    const third = paginate(all, {
      collection: 'goal',
      query: {},
      limit: 2,
      cursor: second.next_cursor,
    });
    if ('error' in third) throw new Error(third.error.message);
    expect(pageIds(third)).toEqual([5]);
    expect(third.next_cursor).toBeNull();
  });

  it('continues after an after-ID that is no longer in the rows', () => {
    const first = paginate([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }], {
      collection: 'goal',
      query: {},
      limit: 2,
    });
    if ('error' in first) throw new Error(first.error.message);

    const page = paginate([{ id: 1 }, { id: 3 }, { id: 4 }], {
      collection: 'goal',
      query: {},
      cursor: first.next_cursor,
    });
    if ('error' in page) throw new Error(page.error.message);

    expect(pageIds(page)).toEqual([3, 4]);
  });

  it('accepts the same query with keys in another order', () => {
    const first = paginate(rows(3), {
      collection: 'goal',
      query: { query: 'backend', state: 'active' },
      limit: 1,
    });
    if ('error' in first) throw new Error(first.error.message);

    const second = paginate(rows(3), {
      collection: 'goal',
      query: { state: 'active', query: 'backend' },
      limit: 1,
      cursor: first.next_cursor,
    });
    if ('error' in second) throw new Error(second.error.message);

    expect(pageIds(second)).toEqual([2]);
  });

  it('ignores limit changes when replaying a cursor', () => {
    const first = paginate(rows(3), { collection: 'goal', query: {}, limit: 1 });
    if ('error' in first) throw new Error(first.error.message);

    const second = paginate(rows(3), {
      collection: 'goal',
      query: {},
      limit: 2,
      cursor: first.next_cursor,
    });
    if ('error' in second) throw new Error(second.error.message);

    expect(pageIds(second)).toEqual([2, 3]);
  });

  it('rejects a cursor from a different query with INVALID_CURSOR', () => {
    const first = paginate(rows(3), {
      collection: 'goal',
      query: { query: 'backend' },
      limit: 1,
    });
    if ('error' in first) throw new Error(first.error.message);

    expect(
      paginate(rows(3), {
        collection: 'goal',
        query: { query: 'frontend' },
        cursor: first.next_cursor,
      }),
    ).toMatchObject({ error: { code: 'INVALID_CURSOR' } });
  });

  it('rejects a cursor from a different collection with INVALID_CURSOR', () => {
    const first = paginate(rows(3), { collection: 'goal', query: {}, limit: 1 });
    if ('error' in first) throw new Error(first.error.message);

    expect(
      paginate(rows(3), {
        collection: 'commitment',
        query: {},
        cursor: first.next_cursor,
      }),
    ).toMatchObject({ error: { code: 'INVALID_CURSOR' } });
  });

  it.each(['', 'junk', 'e30', 'eyJ2IjoxLCJmIjoieCIsImEiOi0xfQ'])(
    'rejects the malformed cursor %j with INVALID_CURSOR',
    (cursor) => {
      expect(paginate(rows(3), { collection: 'goal', query: {}, cursor })).toMatchObject({
        error: { code: 'INVALID_CURSOR' },
      });
    },
  );
});
