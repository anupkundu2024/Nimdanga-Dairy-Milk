import React, { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation } from 'react-router-dom';
import { Banknote, FileCheck, ReceiptText, Scale } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import {
  Action,
  Field,
  Heading,
  Modal,
  Notice,
  Receipt,
  RecordForm,
  col,
  dateField,
  dayCol,
} from './Parts.jsx';
import { LedgerTable, Tabs } from './Ledgers.jsx';
import {
  dateLabel,
  errorText,
  idOf,
  litres,
  methods,
  money,
  titleCase,
  today,
  useResource,
} from './data.js';

export const cycleLabel = (row) =>
  dateLabel(row.start) + ' – ' + dateLabel(row.end);
export const statementColumns = [
  col('Member', 'memberName'),
  { label: 'Cycle', value: cycleLabel },
  col('Milk', 'quantity', litres),
  col('Payable', 'payable', money),
  col('Paid', 'paid', money),
  col('Due', 'due', money),
  {
    label: 'Status',
    value: (r) => r.status,
    render: (r) => (
      <span className={'op-status ' + (r.due > 0 ? 'owing' : 'settled')}>
        {r.status}
      </span>
    ),
  },
];
export const paymentColumns = [
  dayCol,
  col('Member', 'memberName'),
  col('Paid', 'amount', money),
  col('Method', 'method'),
  col('Due after payment', 'due', money),
];
const correctionColumns = [
  dayCol,
  col('Member', 'memberName'),
  col('Type', 'direction', titleCase),
  col('Amount', 'amount', money),
  col('Reason', 'reason'),
];
export const statementEntries = (r) => [
  ['Member', r.memberName],
  ['Member ID', r.memberCode],
  ['Payment cycle', cycleLabel(r)],
  ['Morning milk', litres(r.morning)],
  ['Evening milk', litres(r.evening)],
  ['Total milk', litres(r.quantity)],
  ['Milk amount', money(r.amount)],
  ['Previous due', money(r.previousDue)],
  ['Deductions', money(r.deductions)],
  ['Credits', money(r.credits)],
  ['Total payable', money(r.payable)],
  ['Paid', money(r.paid)],
  ['Remaining due', money(r.due)],
  ['Status', r.status],
  ['Statement', r.closed ? 'Closed' : 'Open'],
];
const paymentEntries = (r) => [
  ['Payment reference', r.reference],
  ['Member', r.memberName],
  ['Member ID', r.memberCode],
  ['Payment date', dateLabel(r.date)],
  ['Payment cycle', cycleLabel(r)],
  ['Milk in cycle', litres(r.quantity)],
  ['Total payable', money(r.payable)],
  ['Amount paid', money(r.amount)],
  ['Remaining due', money(r.due)],
  ['Payment method', r.method],
];

function PayMember({ members, initialId, close, saved }) {
  const { register, watch, setValue, handleSubmit } = useForm({
    defaultValues: {
      memberId: initialId || '',
      date: today(),
      amount: '',
      method: 'Cash',
      notes: '',
    },
  });
  const v = watch();
  const balance = useResource(
    '/statements',
    { memberId: v.memberId, from: v.date, to: v.date },
    Boolean(v.memberId && v.date),
  );
  const statement = balance.rows[0];
  const [review, setReview] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const pending = useRef(false),
    retry = useRef({});
  function check(values) {
    setError('');
    if (
      !statement ||
      statement.closed ||
      Number(values.amount) <= 0 ||
      Number(values.amount) > statement.due
    ) {
      setError('Enter an amount within the available balance for this date.');
      return;
    }
    setReview({
      ...values,
      memberName: statement.memberName,
      due: statement.due,
    });
  }
  async function post() {
    if (pending.current) return;
    const { memberName, due, ...body } = review;
    const signature = JSON.stringify(body);
    if (retry.current.signature !== signature)
      retry.current = { signature, key: crypto.randomUUID() };
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await api.post('/payments', body, {
        headers: { 'Idempotency-Key': retry.current.key },
      });
      saved(response.data);
    } catch (e) {
      setError(errorText(e));
      setReview(null);
      balance.reload();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal title="Make payment" close={() => !busy && close()}>
      {review ? (
        <>
          <p className="op-confirm">
            Confirm payment of <strong>{money(review.amount)}</strong> to{' '}
            <strong>{review.memberName}</strong> by {review.method} on{' '}
            {dateLabel(review.date)}.
          </p>
          <p>
            Remaining due after payment{' '}
            <strong>
              {money(
                (Math.round(review.due * 100) -
                  Math.round(Number(review.amount) * 100)) /
                  100,
              )}
            </strong>
          </p>
          <div className="op-foot">
            <Action
              secondary
              icon={null}
              disabled={busy}
              onClick={() => setReview(null)}
            >
              Go back
            </Action>
            <Action icon={Banknote} disabled={busy} onClick={post}>
              {busy ? 'Saving…' : 'Confirm payment'}
            </Action>
          </div>
        </>
      ) : (
        <form onSubmit={handleSubmit(check)}>
          <div className="op-grid">
            <Field label="Member" wide>
              <select required {...register('memberId')}>
                <option value="">Choose a member</option>
                {members.map((m) => (
                  <option key={idOf(m)} value={idOf(m)}>
                    {m.name} · {m.memberCode}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Payment date">
              <input required type="date" max={today()} {...register('date')} />
            </Field>
            <Field label="Payment method">
              <select required {...register('method')}>
                {methods.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Field>
            <Field label="Amount paid (₹)">
              <input
                type="number"
                min="0.01"
                step="0.01"
                max={statement?.due}
                required
                {...register('amount')}
              />
            </Field>
            <div className="op-field op-balance">
              <small>Amount due on this date</small>
              <strong>
                {statement
                  ? money(statement.due)
                  : balance.loading
                    ? 'Loading…'
                    : '—'}
              </strong>
              {statement?.due > 0 && !statement.closed && (
                <button
                  className="op-link"
                  type="button"
                  onClick={() => setValue('amount', String(statement.due))}
                >
                  Use full amount
                </button>
              )}
            </div>
            <Field label="Notes (optional)" wide>
              <textarea maxLength="500" {...register('notes')} />
            </Field>
          </div>
          <Notice
            error={
              error ||
              balance.error ||
              (statement?.closed
                ? 'This statement is closed. Choose a date in an open cycle.'
                : '')
            }
          />
          <div className="op-foot">
            <Action secondary icon={null} onClick={close}>
              Cancel
            </Action>
            <button
              type="submit"
              className="btn primary"
              disabled={!statement || statement.closed || statement.due <= 0}
            >
              Review payment
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
export function Payments() {
  const { user } = useAuth(),
    admin = user.role === 'admin';
  const { search } = useLocation();
  const [tab, setTab] = useState('statements'),
    [filters, setFilters] = useState({});
  const members = useResource('/members', {}, admin);
  const statements = useResource('/statements', filters),
    history = useResource('/payments', filters, tab === 'history'),
    corrections = useResource('/deductions', filters, tab === 'corrections');
  const showNew = admin && new URLSearchParams(search).get('new') === '1';
  const [form, setForm] = useState(showNew ? 'pay' : ''),
    [selected, setSelected] = useState(null),
    [paper, setPaper] = useState(null),
    [notice, setNotice] = useState('');
  const close = () => {
    setForm('');
    setSelected(null);
  };
  function done(msg) {
    close();
    setNotice(msg);
    statements.reload();
    history.reload();
    corrections.reload();
  }
  const data = { statements, history, corrections }[tab];
  const columns = {
    statements: statementColumns,
    history: paymentColumns,
    corrections: correctionColumns,
  }[tab].filter((c) => admin || c.key !== 'memberName');
  const title = {
    statements: 'Payment statements',
    history: 'Payment history',
    corrections: 'Deductions and credits',
  }[tab];
  const open = (mode, row = null) => {
    setSelected(row);
    setForm(mode);
  };
  const actions = (r) => (
    <>
      {tab === 'statements' ? (
        <>
          <button
            className="op-link"
            onClick={() =>
              setPaper({
                title: 'Payment statement',
                entries: statementEntries(r),
              })
            }
          >
            View statement
          </button>
          {admin && r.due > 0 && !r.closed && (
            <button
              className="op-icon"
              aria-label={'Pay ' + r.memberName}
              onClick={() => open('pay', r)}
            >
              <Banknote size={17} />
            </button>
          )}
          {admin && !r.closed && r.end < today() && (
            <button
              className="op-icon"
              aria-label={'Close statement for ' + r.memberName}
              onClick={() => open('close', r)}
            >
              <FileCheck size={17} />
            </button>
          )}
          {r.closed && <span className="op-status settled">Closed</span>}
        </>
      ) : (
        <button
          type="button"
          className="op-link"
          onClick={() =>
            setPaper({ title: 'Payment receipt', entries: paymentEntries(r) })
          }
        >
          <ReceiptText size={15} /> Receipt
        </button>
      )}
    </>
  );
  return (
    <>
      <Heading
        title={admin ? 'Payments' : 'My payments'}
        subtitle="Review payment cycles, balances, and receipts."
      >
        {admin && (
          <>
            <Action secondary icon={Scale} onClick={() => open('correct')}>
              Deduction or credit
            </Action>
            <Action icon={Banknote} onClick={() => open('pay')}>
              Make payment
            </Action>
          </>
        )}
      </Heading>
      <Notice>{notice}</Notice>
      <Notice error={members.error} />
      <LedgerTable
        title={title}
        resource={data}
        columns={columns}
        filters={filters}
        setFilters={setFilters}
        members={admin ? members.rows : undefined}
        tabs={
          <Tabs
            values={[
              ['statements', 'Cycle statements'],
              ['history', 'Payment history'],
              ['corrections', 'Deductions & credits'],
            ]}
            value={tab}
            onChange={setTab}
          />
        }
        actions={tab === 'corrections' ? undefined : actions}
      />
      {form === 'pay' && (
        <PayMember
          members={members.rows}
          initialId={selected?.memberId}
          close={close}
          saved={(r) => {
            done('Payment recorded.');
            setPaper({ title: 'Payment receipt', entries: paymentEntries(r) });
          }}
        />
      )}
      {form === 'correct' && (
        <RecordForm
          title="Record deduction or credit"
          path="/deductions"
          fields={[
            {
              name: 'memberId',
              label: 'Member',
              options: members.rows.map((m) => [
                idOf(m),
                m.name + ' · ' + m.memberCode,
              ]),
              required: true,
              wide: true,
            },
            dateField,
            {
              name: 'direction',
              label: 'Change to farmer balance',
              required: true,
              value: 'deduction',
              options: [
                ['deduction', 'Deduct from due'],
                ['credit', 'Add to due'],
              ],
            },
            {
              name: 'amount',
              label: 'Amount (₹)',
              required: true,
              type: 'number',
              min: 0.01,
              step: 0.01,
            },
            {
              name: 'reason',
              label: 'Reason',
              required: true,
              type: 'textarea',
              maxLength: 500,
              wide: true,
            },
          ]}
          close={close}
          saved={() => done('Balance adjustment recorded.')}
          confirmText={(v) =>
            (v.direction === 'credit' ? 'Add ' : 'Deduct ') +
            money(v.amount) +
            (v.direction === 'credit' ? ' to ' : ' from ') +
            'the selected member’s balance for ' +
            v.reason +
            '?'
          }
        />
      )}
      {form === 'close' && (
        <RecordForm
          title="Close payment statement"
          fields={[]}
          path="/statements/close"
          transform={() => ({
            memberId: selected.memberId,
            date: selected.end,
          })}
          preview={() => (
            <p>
              {selected.memberName} · {cycleLabel(selected)} ·{' '}
              {money(selected.due)} due
            </p>
          )}
          confirmText={() =>
            'Close this cycle for ' +
            selected.memberName +
            '? Its figures will be locked. Any later correction must be entered in an open cycle.'
          }
          close={close}
          saved={() => done('Payment statement closed.')}
        />
      )}
      {paper && <Receipt {...paper} close={() => setPaper(null)} />}
    </>
  );
}
