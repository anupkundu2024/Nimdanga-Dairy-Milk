import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  FileText,
  Plus,
  Printer,
  Search,
  Share2,
  X,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import {
  dateLabel,
  errorText,
  idOf,
  litres,
  methods,
  money,
  titleCase,
  today,
  trimData,
} from './data.js';
import { saveFile, printRows, shareReceipt } from './exports.js';

export function Heading({ title, subtitle, children }) {
  return (
    <header className="page-head op-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="op-actions">{children}</div>
    </header>
  );
}
export function Action({
  children,
  onClick,
  icon: Icon = Plus,
  secondary = false,
  ...props
}) {
  return (
    <button
      type="button"
      className={'btn ' + (secondary ? 'secondary' : 'primary')}
      onClick={onClick}
      {...props}
    >
      {Icon && <Icon size={17} aria-hidden="true" />}
      {children}
    </button>
  );
}
export function Notice({ error, children }) {
  if (!error && !children) return null;
  const Icon = error ? AlertCircle : CheckCircle2;
  return (
    <div
      className={'op-notice ' + (error ? 'op-bad' : 'op-good')}
      role={error ? 'alert' : 'status'}
    >
      <Icon size={18} />
      <span>{error || children}</span>
    </div>
  );
}
export function Modal({ title, children, close, wide = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={'op-modal' + (wide ? ' op-wide' : '')}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      aria-label={title}
    >
      <div className="op-modal-head">
        <h2>{title}</h2>
        <button
          type="button"
          className="op-icon"
          aria-label="Close"
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>
      <div className="op-modal-body">{children}</div>
    </dialog>
  );
}
export function Field({ label, help, children, wide = false }) {
  return (
    <label className={'field op-field' + (wide ? ' op-span' : '')}>
      <span>{label}</span>
      {children}
      {help && <small>{help}</small>}
    </label>
  );
}
export function DataState({ resource, children }) {
  if (resource.error)
    return (
      <>
        <Notice error={resource.error} />
        <Action secondary icon={null} onClick={resource.reload}>
          Try again
        </Action>
      </>
    );
  if (resource.loading)
    return (
      <p className="op-loading" role="status">
        Loading records…
      </p>
    );
  return children;
}
export function Empty({ children }) {
  return (
    <div className="op-empty">
      <ClipboardList size={28} strokeWidth={1.5} />
      <p>{children || 'No records found.'}</p>
    </div>
  );
}
export function Metrics({ items }) {
  return (
    <div className="op-metrics">
      {items.map(([label, value]) => (
        <div key={label} className="panel op-metric">
          <span>{label}</span>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}
export function Grid({ columns, rows, actions, empty }) {
  const [page, setPage] = useState(0);
  useEffect(() => {
    setPage(0);
  }, [rows]);
  const size = 25;
  const lastPage = Math.max(0, Math.ceil(rows.length / size) - 1);
  const current = Math.min(page, lastPage);
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <>
      <div className="table-wrap op-table-wrap">
        <table>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.label} scope="col">
                  {c.label}
                </th>
              ))}
              {actions && <th scope="col">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {rows.slice(current * size, (current + 1) * size).map((r, i) => (
              <tr key={(idOf(r) || r.memberId || '') + '-' + i}>
                {columns.map((c) => (
                  <td key={c.label}>{c.render ? c.render(r) : cell(c, r)}</td>
                ))}
                {actions && (
                  <td>
                    <div className="op-row-actions">{actions(r)}</div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > size && (
        <div className="op-pager">
          <span>
            {current * size + 1}–{Math.min(rows.length, (current + 1) * size)}{' '}
            of {rows.length}
          </span>
          <button
            type="button"
            aria-label="Previous page"
            onClick={() => setPage(current - 1)}
            disabled={!current}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            aria-label="Next page"
            onClick={() => setPage(current + 1)}
            disabled={current >= lastPage}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      )}
    </>
  );
}
export function cell(col, row) {
  return col.value ? col.value(row) : (row[col.key] ?? '—');
}
export function SearchBox({ value, setValue, placeholder = 'Search records' }) {
  return (
    <label className="op-search">
      <Search size={17} />
      <input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
    </label>
  );
}
export function matches(row, columns, search) {
  return (
    !search.trim() ||
    columns.some((col) =>
      String(cell(col, row))
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    )
  );
}
export function Filters({ filters, setFilters, members, shift = false }) {
  const update = (key, value) =>
    setFilters((prev) => ({ ...prev, [key]: value }));
  return (
    <div className="op-filters">
      <Field label="From">
        <input
          type="date"
          value={filters.from || ''}
          max={filters.to || undefined}
          onChange={(e) => update('from', e.target.value)}
        />
      </Field>
      <Field label="To">
        <input
          type="date"
          value={filters.to || ''}
          min={filters.from || undefined}
          onChange={(e) => update('to', e.target.value)}
        />
      </Field>
      {members && (
        <Field label="Member">
          <select
            value={filters.memberId || ''}
            onChange={(e) => update('memberId', e.target.value)}
          >
            <option value="">All members</option>
            {members.map((m) => (
              <option key={idOf(m)} value={idOf(m)}>
                {m.name} · {m.memberCode}
              </option>
            ))}
          </select>
        </Field>
      )}
      {shift && (
        <Field label="Shift">
          <select
            value={filters.shift || ''}
            onChange={(e) => update('shift', e.target.value)}
          >
            <option value="">Both shifts</option>
            <option value="morning">Morning</option>
            <option value="evening">Evening</option>
          </select>
        </Field>
      )}
    </div>
  );
}
export function Exports({ title, columns, rows, receipt = false }) {
  const { settings } = useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const headers = columns.map((c) => c.label);
  const values = rows.map((r) => columns.map((c) => cell(c, r)));
  async function act(kind) {
    setError('');
    setBusy(true);
    try {
      if (kind === 'print') printRows(settings, title, headers, values);
      else if (kind === 'share')
        await shareReceipt(settings, title, headers, values);
      else if (kind === 'xlsx') {
        const spreadsheet = rows.map((row) =>
          columns.map((c) => (c.excel ? c.excel(row) : cell(c, row))),
        );
        await saveFile(
          kind,
          settings,
          title,
          headers,
          spreadsheet,
          columns.map((c) => c.numberFormat),
        );
      } else await saveFile(kind, settings, title, headers, values);
    } catch (e) {
      if (e.name !== 'AbortError') setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const formatActions = receipt
    ? [
        ['pdf', 'PDF', Download],
        ['print', 'Print', Printer],
        ['share', 'Share', Share2],
      ]
    : [
        ['csv', 'CSV', Download],
        ['xlsx', 'Excel', Download],
        ['pdf', 'PDF', FileText],
        ['print', 'Print', Printer],
      ];
  return (
    <div className="op-export-group">
      <div className="op-actions">
        {formatActions.map(([kind, label, Icon]) => (
          <button
            key={kind}
            className="btn secondary op-small"
            type="button"
            disabled={!rows.length || busy}
            onClick={() => act(kind)}
          >
            <Icon size={15} />
            {label}
          </button>
        ))}
      </div>
      <Notice error={error} />
    </div>
  );
}
export function Receipt({ title, entries, close }) {
  const { settings } = useAuth();
  const rows = entries.map(([name, value]) => ({ name, value }));
  return (
    <Modal title={title} close={close}>
      <div className="op-paper">
        <small>{settings?.societyName || 'Nimdanga Dairy Society'}</small>
        <h3>{title}</h3>
        {settings?.address && <p>{settings.address}</p>}
        <dl>
          {entries.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value ?? '—'}</dd>
            </div>
          ))}
        </dl>
        {settings?.receiptFooter && <p>{settings.receiptFooter}</p>}
      </div>
      <Exports
        title={title}
        columns={[
          { label: 'Detail', key: 'name' },
          { label: 'Value', key: 'value' },
        ]}
        rows={rows}
        receipt
      />
    </Modal>
  );
}
export const dateField = {
  name: 'date',
  label: 'Date',
  type: 'date',
  required: true,
  value: today,
};
export const quantityField = {
  name: 'quantity',
  label: 'Milk quantity (L)',
  type: 'number',
  min: 0.001,
  step: 0.001,
  required: true,
};
export const methodField = {
  name: 'method',
  label: 'Payment method',
  options: methods,
  required: true,
};
export const notesField = {
  name: 'notes',
  label: 'Notes (optional)',
  type: 'textarea',
  wide: true,
};
export const shiftField = {
  name: 'shift',
  label: 'Shift',
  options: [
    ['morning', 'Morning'],
    ['evening', 'Evening'],
  ],
  required: true,
};
export function RecordForm({
  title,
  fields,
  path,
  close,
  saved,
  defaults = {},
  transform = trimData,
  confirmText,
  preview,
  http = 'post',
}) {
  const initial = Object.fromEntries(
    fields
      .filter((f) => f.value !== undefined)
      .map((f) => [
        f.name,
        typeof f.value === 'function' ? f.value() : f.value,
      ]),
  );
  const { register, handleSubmit, watch } = useForm({
    defaultValues: { ...initial, ...defaults },
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState(null);
  const retry = useRef({});
  const live = watch();
  async function submit(values, confirmed = false) {
    if (busy) return;
    setError('');
    try {
      const active = Object.fromEntries(
        fields
          .filter((f) => !f.when || f.when(values))
          .map((f) => [f.name, values[f.name]]),
      );
      const payload = await transform(active);
      if (confirmText && !confirmed) {
        setCheck(values);
        return;
      }
      setBusy(true);
      const signature = JSON.stringify(payload);
      if (retry.current.signature !== signature)
        retry.current = { signature, key: crypto.randomUUID() };
      await api[http](
        typeof path === 'function' ? path(payload) : path,
        payload,
        { headers: { 'Idempotency-Key': retry.current.key } },
      );
      saved();
    } catch (e) {
      setError(errorText(e));
      setCheck(null);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={title}
      close={() => {
        if (!busy) close();
      }}
    >
      {check ? (
        <>
          <p className="op-confirm">{confirmText(check)}</p>
          <Notice error={error} />
          <div className="op-foot">
            <Action
              secondary
              icon={null}
              disabled={busy}
              onClick={() => setCheck(null)}
            >
              Go back
            </Action>
            <Action
              icon={null}
              disabled={busy}
              onClick={() => submit(check, true)}
            >
              {busy ? 'Saving…' : 'Confirm'}
            </Action>
          </div>
        </>
      ) : (
        <form onSubmit={handleSubmit((v) => submit(v))}>
          <div className="form-grid op-grid">
            {fields
              .filter((f) => !f.when || f.when(live))
              .map((f) => {
                const props = {
                  ...register(f.name),
                  required: f.required,
                  min: f.min,
                  max: f.max,
                  step: f.step,
                  placeholder: f.placeholder,
                  maxLength:
                    f.maxLength || (f.type === 'textarea' ? 1000 : undefined),
                };
                return (
                  <Field
                    key={f.name}
                    label={f.label}
                    help={f.help}
                    wide={f.wide}
                  >
                    {f.options ? (
                      <select {...props}>
                        <option value="">
                          {f.required ? 'Choose an option' : 'None'}
                        </option>
                        {f.options.map((o) => {
                          const [value, label] = Array.isArray(o) ? o : [o, o];
                          return (
                            <option value={value} key={value}>
                              {label}
                            </option>
                          );
                        })}
                      </select>
                    ) : f.type === 'textarea' ? (
                      <textarea rows="3" {...props} />
                    ) : f.type === 'checkbox' ? (
                      <input type="checkbox" {...props} />
                    ) : (
                      <input
                        type={f.type || 'text'}
                        accept={f.accept}
                        {...props}
                      />
                    )}
                  </Field>
                );
              })}
          </div>
          {preview && preview(live)}
          <Notice error={error} />
          <div className="op-foot">
            <Action secondary icon={null} disabled={busy} onClick={close}>
              Cancel
            </Action>
            <button className="btn primary" type="submit" disabled={busy}>
              {busy ? 'Saving…' : confirmText ? 'Review' : 'Save'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
export function col(label, key, fn) {
  const column = {
    label,
    key,
    ...(fn ? { value: (row) => fn(row[key]) } : {}),
  };
  if (fn === money || fn === litres) {
    column.excel = (row) => row[key] ?? '';
    column.numberFormat = fn === money ? '"₹"#,##0.00' : '0.###" L"';
  }
  if (fn === dateLabel) {
    column.excel = (row) =>
      row[key] ? new Date(row[key].slice(0, 10) + 'T00:00:00Z') : '';
    column.numberFormat = 'dd/mm/yyyy';
  }
  return column;
}
export const dayCol = col('Date', 'date', dateLabel);
export const shiftCol = col('Shift', 'shift', titleCase);
