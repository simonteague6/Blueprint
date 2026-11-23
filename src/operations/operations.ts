import type BetterSqlite3 from 'better-sqlite3';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import { appMeta, careerDirection } from '../db/schema.js';
import {
  coveredRevisions,
  readCoverage,
  signReadToken,
  type ReadTokenContext,
} from './read-token.js';
import {
  writeError,
  type ApplyChangesResult,
  type CareerDirectionItem,
  type Operations,
  type ReadResult,
  type WriteError,
} from './types.js';

const CAREER_DIRECTION_ID = 'career_direction';

const setCareerDirectionSchema = z
  .object({
    op: z.literal('set_career_direction'),
    data: z
      .object({
        text: z.string().max(1000, 'text must be at most 1000 characters').nullable(),
      })
      .strict(),
  })
  .strict();

interface ParsedChange {
  text: string | null;
}

/** Builds the operations object over an already migrated and bootstrapped dataset. */
export function createOperations(sqlite: BetterSqlite3.Database): Operations {
  const db = drizzle(sqlite);
  const meta = db.select().from(appMeta).where(eq(appMeta.id, 1)).get();
  if (!meta) throw new Error('The dataset has no identity row.');

  const key = Buffer.from(meta.tokenKey, 'hex');
  if (key.length !== 32) throw new Error('The dataset signing key is invalid.');
  const context: ReadTokenContext = { datasetId: meta.datasetId, key };

  return {
    getCareerDirection(): ReadResult<CareerDirectionItem> {
      const row = db
        .select({
          text: careerDirection.text,
          revision: careerDirection.revision,
        })
        .from(careerDirection)
        .where(eq(careerDirection.id, CAREER_DIRECTION_ID))
        .get();
      if (!row) throw new Error('The dataset has no career-direction record.');

      const item: CareerDirectionItem = { id: CAREER_DIRECTION_ID, text: row.text };
      return {
        item,
        read_token: signReadToken(context, [
          { kind: 'career_direction', id: CAREER_DIRECTION_ID, revision: row.revision },
        ]),
      };
    },

    applyChanges(request: unknown): ApplyChangesResult {
      if (typeof request !== 'object' || request === null || Array.isArray(request)) {
        return failure(writeError(null, 'VALIDATION_ERROR', 'The request must be an object.'));
      }

      const record = request as Record<string, unknown>;
      const unknownField = Object.keys(record).find(
        (field) => field !== 'read_tokens' && field !== 'changes',
      );
      if (unknownField) {
        return failure(
          writeError(null, 'VALIDATION_ERROR', `Unknown request field "${unknownField}".`),
        );
      }

      const tokens = record.read_tokens;
      if (!Array.isArray(tokens) || !tokens.every((token) => typeof token === 'string')) {
        return failure(
          writeError(
            null,
            'VALIDATION_ERROR',
            'read_tokens must be an array of read-token strings.',
          ),
        );
      }

      const changes = record.changes;
      if (!Array.isArray(changes) || changes.length === 0) {
        return failure(writeError(null, 'VALIDATION_ERROR', 'changes must be a non-empty array.'));
      }

      const parsed: ParsedChange[] = [];
      const errors: WriteError[] = [];
      for (let index = 0; index < changes.length; index += 1) {
        const result = parseChange(changes[index], index);
        if ('error' in result) errors.push(result.error);
        else parsed.push(result.change);
      }
      if (errors.length > 0) return { applied: false, errors };

      const coverage = readCoverage(context, tokens);
      if (!coverage) {
        return failure(
          writeError(
            null,
            'READ_REQUIRED',
            'The read evidence is not valid for this dataset. Read the career direction again before retrying.',
          ),
        );
      }

      return db.transaction((tx) => {
        const current = tx
          .select({ revision: careerDirection.revision })
          .from(careerDirection)
          .where(eq(careerDirection.id, CAREER_DIRECTION_ID))
          .get();
        if (!current) throw new Error('The dataset has no career-direction record.');

        for (let index = 0; index < parsed.length; index += 1) {
          const covered = coveredRevisions(coverage, 'career_direction', CAREER_DIRECTION_ID);
          if (!covered) {
            return failure(
              writeError(index, 'READ_REQUIRED', 'Read the career direction before changing it.'),
            );
          }
          if (!covered.has(current.revision)) {
            return failure(
              writeError(
                index,
                'STALE_READ',
                'The career direction changed since it was read. Read it again before retrying.',
              ),
            );
          }
        }

        const results = [];
        let bumped = false;
        for (let index = 0; index < parsed.length; index += 1) {
          tx.update(careerDirection)
            .set({
              text: parsed[index].text,
              ...(bumped ? {} : { revision: sql`${careerDirection.revision} + 1` }),
            })
            .where(eq(careerDirection.id, CAREER_DIRECTION_ID))
            .run();
          bumped = true;
          results.push({ change_index: index, id: CAREER_DIRECTION_ID });
        }
        return { applied: true, results };
      });
    },
  };
}

function parseChange(
  change: unknown,
  index: number,
): { change: ParsedChange } | { error: WriteError } {
  const op =
    typeof change === 'object' && change !== null && !Array.isArray(change)
      ? (change as Record<string, unknown>).op
      : undefined;
  if (op !== 'set_career_direction') {
    return {
      error: writeError(
        index,
        'VALIDATION_ERROR',
        typeof op === 'string' ? `Unknown operation "${op}".` : 'Every change needs an op.',
      ),
    };
  }

  const result = setCareerDirectionSchema.safeParse(change);
  if (!result.success) {
    return {
      error: writeError(
        index,
        'VALIDATION_ERROR',
        result.error.issues[0]?.message ?? 'Invalid change.',
      ),
    };
  }
  return { change: { text: result.data.data.text } };
}

function failure(error: WriteError): ApplyChangesResult {
  return { applied: false, errors: [error] };
}
