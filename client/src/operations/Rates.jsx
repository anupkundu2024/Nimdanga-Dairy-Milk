import React, { useRef, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import {
  Action,
  DataState,
  Field,
  Grid,
  Heading,
  Metrics,
  Modal,
  Notice,
  col,
} from './Parts.jsx';
import { dateLabel, errorText, money, today, useResource } from './data.js';

const names = {
  fixed: 'Fixed rate',
  fat: 'FAT table',
  'fat-snf': 'FAT and SNF table',
};
const bandColumns = [
  col('FAT from (%)', 'minFat'),
  col('FAT to (%)', 'maxFat'),
  col('SNF from (%)', 'minSnf'),
  col('SNF to (%)', 'maxSnf'),
  col('Rate per L', 'rate', money),
];
function RateForm({ close, saved }) {
  const { settings } = useAuth();
  const { register, control, watch, handleSubmit } = useForm({
    defaultValues: {
      effectiveDate: today(),
      method: 'fixed',
      purchaseRate: '',
      sellingRate: '',
      bands: [{ minFat: '', maxFat: '', rate: '' }],
    },
  });
  const bands = useFieldArray({ control, name: 'bands' });
  const method = watch('method');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const last = useRef({});
  async function submit(v) {
    if (busy) return;
    setBusy(true);
    setError('');
    const body = {
      effectiveDate: v.effectiveDate,
      method: v.method,
      sellingRate: v.sellingRate,
      ...(method === 'fixed'
        ? { purchaseRate: v.purchaseRate }
        : {
            bands: v.bands.map((b) =>
              method === 'fat'
                ? { minFat: b.minFat, maxFat: b.maxFat, rate: b.rate }
                : b,
            ),
          }),
    };
    const signature = JSON.stringify(body);
    if (last.current.signature !== signature)
      last.current = { signature, key: crypto.randomUUID() };
    try {
      await api.post('/rates', body, {
        headers: { 'Idempotency-Key': last.current.key },
      });
      saved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Set milk rates" close={() => !busy && close()} wide>
      <form onSubmit={handleSubmit(submit)}>
        <div className="op-grid">
          <Field label="Effective from">
            <input type="date" required {...register('effectiveDate')} />
          </Field>
          <Field label="Purchase pricing">
            <select {...register('method')}>
              <option value="fixed">Fixed rate per litre</option>
              <option value="fat">FAT table</option>
              <option value="fat-snf" disabled={!settings?.enableSnf}>
                FAT and SNF table
              </option>
            </select>
          </Field>
          {method === 'fixed' && (
            <Field label="Purchase rate per litre (₹)">
              <input
                type="number"
                min="0"
                step="0.01"
                required
                {...register('purchaseRate')}
              />
            </Field>
          )}
          <Field label="Selling rate per litre (₹)">
            <input
              type="number"
              min="0"
              step="0.01"
              required
              {...register('sellingRate')}
            />
          </Field>
        </div>
        {method !== 'fixed' && (
          <section className="op-bands">
            <h3>Purchase rate table</h3>
            <p>
              Enter the minimum and maximum values covered by each rate. Both
              ends are included.
            </p>
            {bands.fields.map((b, i) => (
              <div className="op-band" key={b.id}>
                {(method === 'fat'
                  ? bandColumns.filter(
                      (c) => !c.key.toLowerCase().includes('snf'),
                    )
                  : bandColumns
                ).map((c) => (
                  <Field
                    label={c.key === 'rate' ? '₹ / L' : c.label}
                    key={c.key}
                  >
                    <input
                      type="number"
                      required
                      step="0.01"
                      min="0"
                      max={c.key === 'rate' ? undefined : 100}
                      {...register('bands.' + i + '.' + c.key)}
                    />
                  </Field>
                ))}
                <button
                  type="button"
                  className="op-icon"
                  disabled={bands.fields.length <= 1}
                  aria-label={'Remove rate row ' + (i + 1)}
                  onClick={() => bands.remove(i)}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
            <Action
              secondary
              icon={Plus}
              onClick={() =>
                bands.append({
                  minFat: '',
                  maxFat: '',
                  minSnf: '',
                  maxSnf: '',
                  rate: '',
                })
              }
            >
              Add rate row
            </Action>
          </section>
        )}
        <Notice error={error} />
        <div className="op-foot">
          <Action secondary icon={null} onClick={close} disabled={busy}>
            Cancel
          </Action>
          <button className="btn primary" type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save rates'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function Rates() {
  const { user } = useAuth();
  const data = useResource('/rates');
  const [form, setForm] = useState(false);
  const [detail, setDetail] = useState(null);
  const [message, setMessage] = useState('');
  const current = data.rows
    .filter((r) => r.effectiveDate <= today())
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0];
  const columns = [
    col('Effective from', 'effectiveDate', dateLabel),
    col('Purchase pricing', 'method', (m) => names[m]),
    {
      label: 'Purchase rate',
      value: (r) =>
        r.method === 'fixed'
          ? money(r.purchaseRate) + ' / L'
          : r.bands.length + ' rate rows',
    },
    col('Selling rate / L', 'sellingRate', money),
  ];
  return (
    <>
      <Heading
        title="Milk rates"
        subtitle="Set purchase and selling prices by their effective date."
      >
        {user.role === 'admin' && (
          <Action onClick={() => setForm(true)}>Set milk rates</Action>
        )}
      </Heading>
      <Notice>{message}</Notice>
      {current && (
        <Metrics
          items={[
            [
              'Current purchase rate',
              current.method === 'fixed'
                ? money(current.purchaseRate) + ' / L'
                : names[current.method],
            ],
            ['Current selling rate', money(current.sellingRate) + ' / L'],
            ['Effective from', dateLabel(current.effectiveDate)],
          ]}
        />
      )}
      <section className="panel op-card">
        <h2>Rate history</h2>
        <DataState resource={data}>
          <Grid
            rows={data.rows}
            columns={columns}
            actions={(r) =>
              r.method !== 'fixed' ? (
                <button
                  type="button"
                  className="op-link"
                  onClick={() => setDetail(r)}
                >
                  View table
                </button>
              ) : (
                '—'
              )
            }
            empty="No prices have been set. Add the society’s actual rates to start collecting milk."
          />
        </DataState>
      </section>
      {form && (
        <RateForm
          close={() => setForm(false)}
          saved={() => {
            setForm(false);
            setMessage('Milk rates saved.');
            data.reload();
          }}
        />
      )}
      {detail && (
        <Modal
          title={'Rate table · ' + dateLabel(detail.effectiveDate)}
          close={() => setDetail(null)}
          wide
        >
          <Grid
            rows={detail.bands}
            columns={
              detail.method === 'fat'
                ? bandColumns.filter(
                    (c) => !c.key.toLowerCase().includes('snf'),
                  )
                : bandColumns
            }
          />
        </Modal>
      )}
    </>
  );
}
