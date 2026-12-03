import React, { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  ClipboardList,
  FileUp,
  Milk,
  Moon,
  Pencil,
  ReceiptText,
  Search,
  Sun,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import {
  Action,
  DataState,
  Exports,
  Field,
  Filters,
  Grid,
  Heading,
  Modal,
  Notice,
  Receipt,
  SearchBox,
  col,
  dayCol,
  matches,
  shiftCol,
} from './Parts.jsx';
import {
  dateLabel,
  errorText,
  idOf,
  litres,
  money,
  titleCase,
  today,
  trimData,
  useResource,
} from './data.js';

export const milkColumns = [
  dayCol,
  col('Member', 'memberName'),
  shiftCol,
  col('Milk', 'quantity', litres),
  col('FAT', 'fat', (n) => n + '%'),
  col('Rate / L', 'rate', money),
  col('Amount', 'amount', money),
];
function receiptItems(row) {
  return [
    ['Member', row.memberName],
    ['Member ID', row.memberCode],
    ['Date', dateLabel(row.date)],
    ['Shift', titleCase(row.shift)],
    ['Milk supplied', litres(row.quantity)],
    ['FAT', row.fat + '%'],
    ['Rate per litre', money(row.rate)],
    ['Milk amount', money(row.amount)],
  ];
}
function MemberPicker({ members, memberId, onChange }) {
  const selected = members.find((m) => idOf(m) === memberId);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const choices = members.filter(
    (m) =>
      !m.suspended &&
      (m.name + ' ' + m.memberCode)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <div className="op-member-picker">
      <label className="field op-field">
        <span>Member</span>
        <div className="op-search">
          <Search size={17} />
          <input
            type="search"
            autoComplete="off"
            role="combobox"
            aria-expanded={open}
            aria-controls="op-member-options"
            placeholder="Search by name or member ID"
            value={
              selected ? selected.name + ' · ' + selected.memberCode : query
            }
            onFocus={() => setOpen(true)}
            onBlur={(e) => {
              if (
                !e.currentTarget
                  .closest('.op-member-picker')
                  .contains(e.relatedTarget)
              )
                setOpen(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false);
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                document.querySelector('#op-member-options button')?.focus();
              }
              if (e.key === 'Enter' && open && choices.length === 1) {
                e.preventDefault();
                onChange(idOf(choices[0]));
                setQuery('');
                setOpen(false);
              }
            }}
            onChange={(e) => {
              onChange('');
              setQuery(e.target.value);
              setOpen(true);
            }}
          />
        </div>
      </label>
      {open && (
        <div
          className="op-member-options"
          id="op-member-options"
          role="listbox"
          aria-label="Members"
        >
          {choices.length ? (
            choices.map((m) => (
              <button
                type="button"
                role="option"
                aria-selected={idOf(m) === memberId}
                key={idOf(m)}
                onClick={() => {
                  onChange(idOf(m));
                  setQuery('');
                  setOpen(false);
                }}
              >
                {m.name}
                <small>{m.memberCode}</small>
              </button>
            ))
          ) : (
            <p>No matching members.</p>
          )}
        </div>
      )}
    </div>
  );
}
function QuoteCard({ quote, quantity, error, inline = false }) {
  return (
    <aside
      className={
        inline ? 'op-quote op-quote-inline' : 'panel op-quote op-quote-side'
      }
    >
      <h2>Delivery amount</h2>
      <dl>
        <div>
          <dt>Milk quantity</dt>
          <dd>{quantity ? litres(quantity) : '—'}</dd>
        </div>
        <div>
          <dt>Rate per litre</dt>
          <dd>{quote ? money(quote.rate) : '—'}</dd>
        </div>
      </dl>
      <small>Amount payable</small>
      <strong>{quote ? money(quote.amount) : '—'}</strong>
      <p>Uses the milk rate for the collection date.</p>
      <Notice error={error} />
    </aside>
  );
}
export function MilkEntry() {
  const { settings, user } = useAuth();
  const { state } = useLocation();
  const edit = state?.record;
  const nav = useNavigate();
  const members = useResource('/members');
  const defaults = {
    memberId: edit?.memberId || '',
    date: edit?.date || today(),
    shift:
      edit?.shift ||
      (Number(
        new Intl.DateTimeFormat('en-GB', {
          hour: '2-digit',
          timeZone: 'Asia/Kolkata',
        }).format(new Date()),
      ) < 14
        ? 'morning'
        : 'evening'),
    quantity: edit?.quantity ?? '',
    fat: edit?.fat ?? '',
    snf: edit?.snf ?? '',
    milkType: edit?.milkType || '',
    notes: edit?.notes || '',
    additional: false,
    reason: '',
  };
  const { register, watch, setValue, reset, handleSubmit } = useForm({
    defaultValues: defaults,
  });
  const v = watch();
  const [quote, setQuote] = useState(null);
  const [quoteError, setQuoteError] = useState('');
  const [quoteVersion, refreshQuote] = useState(0);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const retry = useRef({});
  const saveNext = useRef(false);
  function payload(values) {
    return trimData({
      ...values,
      snf: settings?.enableSnf ? values.snf : undefined,
      milkType: settings?.enableMilkType ? values.milkType : undefined,
      additional:
        !edit && user.role === 'admin' ? !!values.additional : undefined,
      reason: edit || values.additional ? values.reason : undefined,
    });
  }
  const serialized = JSON.stringify(payload(v));
  useEffect(() => {
    const values = JSON.parse(serialized);
    setQuote(null);
    setQuoteError('');
    if (
      !values.memberId ||
      !values.shift ||
      !values.date ||
      !(Number(values.quantity) > 0) ||
      values.fat === undefined ||
      values.fat === ''
    )
      return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api
        .post(
          '/collections/quote',
          edit ? { ...values, recordId: idOf(edit) } : values,
          { signal: controller.signal },
        )
        .then(({ data }) => {
          if (!controller.signal.aborted)
            setQuote({ ...data, signature: serialized });
        })
        .catch((e) => {
          if (!controller.signal.aborted) setQuoteError(errorText(e));
        });
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [serialized, edit, quoteVersion]);
  async function save(values) {
    if (pending.current) return;
    setError('');
    setOk('');
    if (!values.memberId) {
      setError('Choose a member first.');
      return;
    }
    const body = payload(values);
    const signature = JSON.stringify(body);
    if (quote?.signature !== signature) {
      setError('Wait for the milk amount before saving.');
      return;
    }
    if (retry.current.signature !== signature)
      retry.current = { signature, key: crypto.randomUUID() };
    pending.current = true;
    setBusy(true);
    try {
      const config = { headers: { 'Idempotency-Key': retry.current.key } };
      body.expectedRuleId = quote.ruleId;
      if (edit) await api.patch('/collections/' + idOf(edit), body, config);
      else await api.post('/collections', body, config);
      if (saveNext.current && !edit) {
        const memberName = members.rows.find(
          (m) => idOf(m) === values.memberId,
        )?.name;
        setOk('Milk saved for ' + (memberName || 'this member') + '.');
        reset({
          ...defaults,
          date: values.date,
          shift: values.shift,
          memberId: '',
          quantity: '',
          fat: '',
          snf: '',
          notes: '',
          milkType: '',
          additional: false,
          reason: '',
        });
        retry.current = {};
        document.querySelector('.op-member-picker input')?.focus();
      } else
        nav('/records', {
          state: {
            message: edit ? 'Milk record corrected.' : 'Milk record saved.',
          },
        });
    } catch (e) {
      setError(errorText(e));
      if (e.response?.status === 409) refreshQuote((n) => n + 1);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <Heading
        title={edit ? 'Correct milk record' : 'Add milk'}
        subtitle="Record a member’s delivery and check the amount before saving."
      >
        <Action secondary icon={ClipboardList} onClick={() => nav('/records')}>
          Milk records
        </Action>
      </Heading>
      <Notice>{ok}</Notice>
      <div className="op-entry-layout">
        <section className="panel op-card">
          <div className="op-section-head">
            <Milk size={20} />
            <h2>Milk delivery</h2>
          </div>
          <DataState resource={members}>
            <form onSubmit={handleSubmit(save)}>
              <div className="op-grid form-grid">
                <div className="op-span">
                  <MemberPicker
                    members={members.rows}
                    memberId={v.memberId}
                    onChange={(id) => setValue('memberId', id)}
                  />
                </div>
                <Field label="Collection date">
                  <input
                    type="date"
                    required
                    max={today()}
                    {...register('date')}
                  />
                </Field>
                <fieldset className="op-shift">
                  <legend>Shift</legend>
                  <div>
                    {[
                      ['morning', Sun],
                      ['evening', Moon],
                    ].map(([s, Icon]) => (
                      <label
                        key={s}
                        className={v.shift === s ? 'selected' : ''}
                      >
                        <input type="radio" value={s} {...register('shift')} />
                        <Icon size={15} />
                        {titleCase(s)}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <Field label="Milk quantity (L)">
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    required
                    placeholder="0.000"
                    {...register('quantity')}
                  />
                </Field>
                <Field label="FAT (%)">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    required
                    placeholder="0.00"
                    {...register('fat')}
                  />
                </Field>
                {settings?.enableSnf && (
                  <Field label="SNF (%)">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      {...register('snf')}
                    />
                  </Field>
                )}
                {settings?.enableMilkType && (
                  <Field label="Milk type (optional)">
                    <input maxLength="40" {...register('milkType')} />
                  </Field>
                )}
                <Field label="Notes (optional)" wide>
                  <textarea rows="2" maxLength="500" {...register('notes')} />
                </Field>
                {user.role === 'admin' && !edit && (
                  <label className="op-checkbox op-span">
                    <input type="checkbox" {...register('additional')} />
                    Additional delivery for this shift
                  </label>
                )}
                {(edit || v.additional) && (
                  <Field label="Reason for this change" wide>
                    <input
                      required
                      minLength="3"
                      maxLength="500"
                      {...register('reason')}
                    />
                  </Field>
                )}
              </div>
              <QuoteCard
                quote={quote}
                quantity={v.quantity}
                error={quoteError}
                inline
              />
              <Notice error={error} />
              <div className="op-foot">
                <button
                  type="submit"
                  className="btn primary"
                  disabled={busy || quote?.signature !== serialized}
                  onClick={() => {
                    saveNext.current = false;
                  }}
                >
                  <Check size={17} />
                  {busy ? 'Saving…' : edit ? 'Save correction' : 'Save milk'}
                </button>
                {!edit && (
                  <button
                    className="btn secondary"
                    type="submit"
                    disabled={busy || quote?.signature !== serialized}
                    onClick={() => {
                      saveNext.current = true;
                    }}
                  >
                    Save and add next
                  </button>
                )}
              </div>
            </form>
          </DataState>
        </section>
        <QuoteCard quote={quote} quantity={v.quantity} error={quoteError} />
      </div>
    </>
  );
}
export function MilkImport({ close, done }) {
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const key = useRef('');
  async function read(file) {
    setPreview(null);
    setRows([]);
    setError('');
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > 1024 * 1024)
        throw new Error('Choose a CSV smaller than 1 MB.');
      const { parse } = await import('csv-parse/browser/esm/sync');
      const data = parse(await file.text(), {
        columns: true,
        bom: true,
        trim: true,
        skip_empty_lines: true,
      });
      if (!data.length) throw new Error('The file has no delivery rows.');
      for (const header of ['memberCode', 'date', 'shift', 'quantity', 'fat'])
        if (!(header in data[0]))
          throw new Error('Missing CSV column: ' + header);
      const parsed = data.map(trimData);
      const result = await api.post('/collections/import/preview', {
        rows: parsed,
      });
      setRows(
        parsed.map((row, i) => ({
          ...row,
          expectedRuleId: result.data.rows[i]?.ruleId,
        })),
      );
      setPreview(result.data);
      key.current = crypto.randomUUID();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function commit() {
    setBusy(true);
    setError('');
    try {
      await api.post(
        '/collections/import',
        { rows },
        { headers: { 'Idempotency-Key': key.current } },
      );
      done();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Import milk records" close={() => !busy && close()} wide>
      <p>
        Use a CSV with these column names. Dates use YYYY-MM-DD and shifts use
        morning or evening.
      </p>
      <code className="op-template">
        memberCode,date,shift,quantity,fat,snf,milkType,notes
      </code>
      <Field label="CSV file">
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          onChange={(e) => read(e.target.files[0])}
        />
      </Field>
      {preview && (
        <>
          <h3>Preview · {rows.length} rows</h3>
          <Grid
            rows={preview.rows || []}
            columns={[
              col('Row', 'row'),
              { label: 'Result', value: (r) => (r.valid ? 'Ready' : r.error) },
              {
                label: 'Amount',
                value: (r) => (r.valid ? money(r.amount) : '—'),
              },
            ]}
          />
        </>
      )}
      <Notice error={error} />
      <div className="op-foot">
        <Action secondary icon={null} onClick={close} disabled={busy}>
          Cancel
        </Action>
        <Action
          icon={FileUp}
          onClick={commit}
          disabled={!preview?.valid || busy}
        >
          {busy ? 'Working…' : 'Import records'}
        </Action>
      </div>
    </Modal>
  );
}
export function MilkRecords() {
  const { user } = useAuth();
  const nav = useNavigate();
  const { state, search: query } = useLocation();
  const [filters, setFilters] = useState(() => ({
    memberId: new URLSearchParams(query).get('memberId') || '',
  }));
  const data = useResource('/collections', filters);
  const members = useResource('/members', {}, user.role !== 'member');
  const [search, setSearch] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [upload, setUpload] = useState(false);
  const [notice, setNotice] = useState(state?.message || '');
  const columns =
    user.role === 'member'
      ? milkColumns.filter((c) => c.key !== 'memberName')
      : milkColumns;
  const rows = data.rows.filter(
    (r) =>
      matches(r, columns, search) ||
      (r.memberCode || '').toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <>
      <Heading
        title={user.role === 'member' ? 'My milk' : 'Milk records'}
        subtitle="Review deliveries, milk rates, and collection receipts."
      >
        {user.role === 'admin' && (
          <Action secondary icon={FileUp} onClick={() => setUpload(true)}>
            Import CSV
          </Action>
        )}
        {user.role !== 'member' && (
          <Action onClick={() => nav('/add-milk')}>Add milk</Action>
        )}
      </Heading>
      <Notice>{notice}</Notice>
      <section className="panel op-card">
        <Filters
          filters={filters}
          setFilters={setFilters}
          members={user.role !== 'member' ? members.rows : undefined}
          shift
        />
        <div className="op-tools">
          <SearchBox value={search} setValue={setSearch} />
          <Exports title="Milk collection" columns={columns} rows={rows} />
        </div>
        <DataState resource={data}>
          <Grid
            rows={rows}
            columns={columns}
            empty="No milk deliveries match these filters."
            actions={(r) => (
              <>
                <button
                  type="button"
                  className="op-icon"
                  aria-label={'Receipt for ' + r.memberName}
                  onClick={() => setReceipt(r)}
                >
                  <ReceiptText size={17} />
                </button>
                {user.role === 'admin' && (
                  <button
                    type="button"
                    className="op-icon"
                    aria-label={'Correct milk record for ' + r.memberName}
                    onClick={() => nav('/add-milk', { state: { record: r } })}
                  >
                    <Pencil size={16} />
                  </button>
                )}
              </>
            )}
          />
        </DataState>
      </section>
      {receipt && (
        <Receipt
          title="Milk receipt"
          entries={receiptItems(receipt)}
          close={() => setReceipt(null)}
        />
      )}
      {upload && (
        <MilkImport
          close={() => setUpload(false)}
          done={() => {
            setUpload(false);
            setNotice('Milk records imported.');
            data.reload();
          }}
        />
      )}
    </>
  );
}
