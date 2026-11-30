import { useEffect, useMemo, useState } from 'react';
import type { PeriodFields } from '../../operations/types.js';
import { PencilIcon } from '../goals/PencilIcon.js';
import { COMMITMENT_TYPE_LABELS } from '../labels.js';
import { PeriodEditor } from './PeriodEditor.js';
import type { PeriodsClient } from './client.js';
import { formatPeriodRange } from './dates.js';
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
      <div className="periods-head">
        <h1>Periods</h1>
        {state.status === 'ready' && form === undefined ? (
          <button type="button" className="period-new" onClick={() => setForm({ kind: 'create' })}>
            New period
          </button>
        ) : null}
      </div>

      {state.status === 'error' ? (
        <p className="period-error" role="alert">
          Could not load periods: {state.error}
        </p>
      ) : null}

      {state.status === 'ready' ? (
        <>
          {form === undefined ? null : (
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

          <ol className="period-list" aria-label="Period cards">
            {state.periods.map((period) => {
              const count = period.commitments.length;
              return (
                <li key={period.id}>
                  <article className="period-card" aria-labelledby={`${period.id}-title`}>
                    <div className="period-card-head">
                      <h2 id={`${period.id}-title`}>{period.name}</h2>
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
                      {formatPeriodRange(period.start_date, period.end_date)}
                    </p>
                    {period.university ? (
                      <p className="period-university">University period</p>
                    ) : null}
                    <div className="period-commitments">
                      <h3>
                        {count === 0
                          ? 'No commitments'
                          : `${count} commitment${count === 1 ? '' : 's'}`}
                      </h3>
                      {count === 0 ? null : (
                        <ul className="period-commitment-list" aria-label="Commitments">
                          {period.commitments.map((commitment) => (
                            <li key={commitment.id} className="period-commitment">
                              <span className="period-commitment-title">{commitment.title}</span>
                              <span className="period-commitment-type">
                                {COMMITMENT_TYPE_LABELS[commitment.type]}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </article>
                </li>
              );
            })}
          </ol>
        </>
      ) : null}
    </section>
  );
}
