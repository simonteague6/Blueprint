import { useEffect, useMemo, useState } from 'react';
import type { PeriodFields } from '../../operations/types.js';
import { PencilIcon } from '../goals/PencilIcon.js';
import { PeriodEditor } from './PeriodEditor.js';
import type { PeriodsClient } from './client.js';
import { createPeriodsStore, type PeriodRefusal } from './periods.js';
import { usePeriods } from './usePeriods.js';
import './periods.css';

type FormTarget = { kind: 'create' } | { kind: 'edit'; id: string };

export function PeriodsScreen({ client }: { client: PeriodsClient }) {
  const store = useMemo(() => createPeriodsStore(client), [client]);
  const state = usePeriods(store);
  const [form, setForm] = useState<FormTarget>();

  useEffect(() => {
    setForm(undefined);
    void store.load();
  }, [store]);

  const editing =
    form?.kind === 'edit' && state.status === 'ready'
      ? state.periods.find((period) => period.id === form.id)
      : undefined;

  async function save(values: PeriodFields): Promise<PeriodRefusal | undefined> {
    if (form === undefined) return undefined;
    const refusal =
      form.kind === 'create' ? await store.create(values) : await store.update(form.id, values);
    if (refusal === undefined) setForm(undefined);
    return refusal;
  }

  return (
    <section className="periods" aria-label="Periods">
      <h1>Periods</h1>

      {state.status === 'error' ? (
        <p className="period-error" role="alert">
          Could not load periods: {state.error}
        </p>
      ) : null}

      {state.status === 'ready' ? (
        <>
          {form === undefined ? (
            <button
              type="button"
              className="period-new"
              onClick={() => setForm({ kind: 'create' })}
            >
              New period
            </button>
          ) : (
            <PeriodEditor
              key={form.kind === 'edit' ? form.id : 'create'}
              initial={editing}
              onSave={save}
              onClose={() => setForm(undefined)}
            />
          )}

          {state.periods.length === 0 && form === undefined ? (
            <p className="period-empty">No periods yet</p>
          ) : null}

          <ol className="period-list">
            {state.periods.map((period) => (
              <li key={period.id} className="period-card">
                <div className="period-card-head">
                  <h2>{period.name}</h2>
                  {form === undefined ? (
                    <button
                      type="button"
                      className="period-edit"
                      aria-label={`Edit ${period.name}`}
                      onClick={() => setForm({ kind: 'edit', id: period.id })}
                    >
                      <PencilIcon />
                    </button>
                  ) : null}
                </div>
                <p className="period-dates">
                  <time dateTime={period.start_date}>{period.start_date}</time> to{' '}
                  <time dateTime={period.end_date}>{period.end_date}</time>
                </p>
                {period.university ? <p className="period-university">University period</p> : null}
                {period.commitments.length === 0 ? (
                  <p className="period-placements">No commitments placed</p>
                ) : (
                  <ul className="period-placements" aria-label="Placed commitments">
                    {period.commitments.map((commitment) => (
                      <li key={commitment.id}>{commitment.title}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        </>
      ) : null}
    </section>
  );
}
