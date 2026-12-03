import React, { useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpRight,
  Banknote,
  ClipboardList,
  Droplets,
  FileText,
  ReceiptText,
  SlidersHorizontal,
  Truck,
} from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import {
  Action,
  DataState,
  Exports,
  Filters,
  Grid,
  Heading,
  Metrics,
  Notice,
  Receipt,
  RecordForm,
  SearchBox,
  col,
  dateField,
  dayCol,
  matches,
  methodField,
  notesField,
  quantityField,
  shiftCol,
  shiftField,
} from './Parts.jsx';
import {
  dateLabel,
  idOf,
  litres,
  money,
  titleCase,
  today,
  trimData,
  useResource,
} from './data.js';

export const stockColumns = [
  dayCol,
  col('Movement', 'type', titleCase),
  col('Direction', 'direction', titleCase),
  col('Milk', 'quantity', litres),
  col('Balance', 'balance', litres),
  { label: 'Details', value: (r) => r.reason || r.buyer || '—' },
];
export const saleColumns = [
  dayCol,
  col('Buyer', 'buyer'),
  col('Milk', 'quantity', litres),
  col('Rate / L', 'rate', money),
  col('Sale amount', 'amount', money),
  col('Received', 'received', money),
  col('Due', 'due', money),
];
export const wasteColumns = [
  dayCol,
  shiftCol,
  col('Milk', 'quantity', litres),
  col('Reason', 'reason'),
  {
    label: 'Source',
    value: (r) => (r.rejected ? 'Before collection' : 'From stock'),
  },
  col('Stock loss', 'loss', money),
];
export const financeColumns = [
  dayCol,
  col('Type', 'type', titleCase),
  col('Category', 'category'),
  col('Amount', 'amount', money),
  { label: 'Origin', value: (r) => (r.derived ? 'Automatic' : 'Entered') },
  { label: 'Description', value: (r) => r.description || r.notes || '—' },
];
export const buyerColumns = [
  dayCol,
  col('Buyer', 'buyer'),
  col('Received', 'amount', money),
  col('Payment method', 'method'),
];
export const expenseCategories = [
  'Transportation',
  'Electricity',
  'Staff Salary',
  'Equipment',
  'Maintenance',
  'Packaging',
  'Other Expenses',
];
const buyer = {
  name: 'buyer',
  label: 'Buyer name',
  required: true,
  maxLength: 100,
};
const rate = {
  name: 'rate',
  label: 'Rate per litre (₹)',
  type: 'number',
  min: 0,
  step: 0.01,
};
const reason = {
  name: 'reason',
  label: 'Reason',
  required: true,
  maxLength: 500,
  wide: true,
};
const amount = {
  name: 'amount',
  label: 'Amount (₹)',
  type: 'number',
  required: true,
  min: 0.01,
  step: 0.01,
};
export function LedgerTable({
  title,
  resource,
  columns,
  rows = resource.rows,
  filters,
  setFilters,
  members,
  shift,
  actions,
  tabs,
  empty,
}) {
  const [search, setSearch] = useState('');
  const filtered = rows.filter((row) => matches(row, columns, search));
  return (
    <section className="panel op-card">
      {tabs}
      {filters && (
        <Filters
          filters={filters}
          setFilters={setFilters}
          members={members}
          shift={shift}
        />
      )}
      <div className="op-tools">
        <SearchBox value={search} setValue={setSearch} />
        <Exports title={title} columns={columns} rows={filtered} />
      </div>
      <DataState resource={resource}>
        <Grid
          rows={filtered}
          columns={columns}
          actions={actions}
          empty={empty}
        />
      </DataState>
    </section>
  );
}
export function Tabs({ values, value, onChange }) {
  return (
    <div className="op-tabs">
      {values.map(([id, name]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          className={value === id ? 'active' : ''}
          onClick={() => onChange(id)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
const sum = (rows, field) =>
  rows.reduce((n, row) => n + (Number(row[field]) || 0), 0);
export function Stock() {
  const { user } = useAuth();
  const [filters, setFilters] = useState({ from: today(), to: today() });
  const ledger = useResource('/stock', filters);
  const totals = useResource('/summary', filters);
  const [modal, setModal] = useState('');
  const [message, setMessage] = useState('');
  const done = () => {
    setMessage(
      modal === 'dispatch' ? 'Dispatch saved.' : 'Stock adjustment saved.',
    );
    setModal('');
    ledger.reload();
    totals.reload();
  };
  const s = totals.data;
  return (
    <>
      <Heading
        title="Milk stock"
        subtitle="Track milk received, milk sent out, and the closing balance."
      >
        {user.role === 'admin' && (
          <Action
            secondary
            icon={SlidersHorizontal}
            onClick={() => setModal('adjust')}
          >
            Adjust stock
          </Action>
        )}
        {(user.role === 'admin' || user.canSell) && (
          <Action icon={Truck} onClick={() => setModal('dispatch')}>
            Record dispatch
          </Action>
        )}
      </Heading>
      <Notice>{message}</Notice>
      <Notice error={totals.error} />
      {s && (
        <Metrics
          items={[
            ['Opening stock', litres(s.openingStock)],
            ['Milk received', litres(s.quantity)],
            ['Milk sold directly', litres(s.directSold)],
            ['Milk dispatched', litres(s.dispatched)],
            ['Milk wasted', litres(s.wasted)],
            ['Net adjustments', litres(s.adjustments)],
            ['Closing stock', litres(s.stock)],
          ]}
        />
      )}
      <LedgerTable
        title="Milk stock movements"
        resource={ledger}
        columns={stockColumns}
        filters={filters}
        setFilters={setFilters}
        empty="No stock movements in this period."
      />
      {modal === 'dispatch' && (
        <RecordForm
          title="Record milk dispatch"
          fields={[dateField, buyer, quantityField, notesField]}
          path="/dispatches"
          close={() => setModal('')}
          saved={done}
          confirmText={(v) =>
            'Send ' +
            litres(v.quantity) +
            ' to ' +
            v.buyer +
            ' on ' +
            dateLabel(v.date) +
            '? This milk will leave the stock balance.'
          }
        />
      )}
      {modal === 'adjust' && (
        <RecordForm
          title="Adjust stock"
          fields={[
            dateField,
            {
              name: 'direction',
              label: 'Adjustment',
              options: [
                ['in', 'Add milk'],
                ['out', 'Remove milk'],
              ],
              required: true,
              value: 'in',
            },
            quantityField,
            {
              ...rate,
              required: true,
              label: 'Cost per litre (₹)',
              when: (v) => v.direction === 'in',
            },
            reason,
          ]}
          path="/adjustments"
          close={() => setModal('')}
          saved={done}
          confirmText={(v) =>
            (v.direction === 'in' ? 'Add ' : 'Remove ') +
            litres(v.quantity) +
            ' for ' +
            v.reason +
            '?'
          }
        />
      )}
    </>
  );
}

export function Sales() {
  const addNew = new URLSearchParams(useLocation().search).get('new') === '1';
  const [filters, setFilters] = useState({});
  const sales = useResource('/sales', filters);
  const receipts = useResource('/buyer-payments', filters);
  const [tab, setTab] = useState('sales');
  const [modal, setModal] = useState(addNew ? 'sale' : '');
  const moves = useResource('/stock', {}, modal === 'sale');
  const rates = useResource('/rates', {}, modal === 'sale');
  const free = moves.rows.filter(
    (m) => m.type === 'dispatch' && !m.linkedSaleId,
  );
  const [sale, setSale] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [message, setMessage] = useState('');
  const done = () => {
    setMessage(modal === 'sale' ? 'Sale saved.' : 'Buyer payment received.');
    setModal('');
    sales.reload();
    receipts.reload();
    moves.reload();
  };
  const fields = [
    dateField,
    {
      name: 'dispatchId',
      label: 'Link a previous dispatch (optional)',
      options: free.map((r) => [
        r.sourceId,
        r.buyer + ' · ' + litres(r.quantity) + ' · ' + dateLabel(r.date),
      ]),
      wide: true,
      help: 'Choose a dispatch to use its milk without removing stock again.',
    },
    { ...buyer, when: (v) => !v.dispatchId },
    { ...quantityField, when: (v) => !v.dispatchId },
    {
      ...rate,
      label: 'Selling rate per litre (₹, optional)',
      help: 'Leave empty to use the selling rate for this date.',
    },
    {
      name: 'received',
      label: 'Amount received (₹)',
      type: 'number',
      value: '0',
      min: 0,
      step: 0.01,
      required: true,
    },
    { ...methodField, value: 'Cash' },
    notesField,
  ];
  function total(v) {
    const linked = free.find((row) => row.sourceId === v.dispatchId);
    const actual =
      v.rate !== '' && v.rate != null
        ? v.rate
        : rates.rows
            .filter((r) => r.effectiveDate <= v.date)
            .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0]
            ?.sellingRate;
    if (actual == null || !(Number(linked?.quantity || v.quantity) > 0))
      return null;
    const ml = Math.round(Number(linked?.quantity || v.quantity) * 1000);
    return Math.round((ml * Math.round(Number(actual) * 100)) / 1000) / 100;
  }
  function salePayload(v) {
    const dispatch = free.find((r) => r.sourceId === v.dispatchId);
    return trimData(
      dispatch
        ? { ...v, buyer: dispatch.buyer, quantity: dispatch.quantity }
        : v,
    );
  }
  return (
    <>
      <Heading
        title="Milk sales"
        subtitle="Record sales and follow up on money owed by buyers."
      >
        <Action onClick={() => setModal('sale')}>Record sale</Action>
      </Heading>
      <Notice>{message}</Notice>
      {sales.data && (
        <Metrics
          items={[
            ['Milk sold', litres(sum(sales.rows, 'quantity'))],
            ['Sales value', money(sum(sales.rows, 'amount'))],
            ['Amount received', money(sum(sales.rows, 'received'))],
            ['Buyer due', money(sum(sales.rows, 'due'))],
          ]}
        />
      )}
      <LedgerTable
        title={tab === 'sales' ? 'Milk sales' : 'Buyer payments'}
        columns={tab === 'sales' ? saleColumns : buyerColumns}
        resource={tab === 'sales' ? sales : receipts}
        filters={filters}
        setFilters={setFilters}
        tabs={
          <Tabs
            values={[
              ['sales', 'Sales history'],
              ['receipts', 'Buyer payments'],
            ]}
            value={tab}
            onChange={setTab}
          />
        }
        actions={(r) =>
          tab === 'sales' ? (
            <>
              {r.due > 0 && (
                <button
                  className="op-link"
                  type="button"
                  onClick={() => {
                    setSale(r);
                    setModal('receive');
                  }}
                >
                  Receive payment
                </button>
              )}
              <button
                className="op-icon"
                aria-label="Sale receipt"
                onClick={() =>
                  setReceipt({
                    title: 'Milk sale receipt',
                    entries: [
                      ['Buyer', r.buyer],
                      ['Date', dateLabel(r.date)],
                      ['Quantity', litres(r.quantity)],
                      ['Selling rate', money(r.rate)],
                      ['Sale amount', money(r.amount)],
                      ['Received to date', money(r.received)],
                      ['Due', money(r.due)],
                    ],
                  })
                }
              >
                <ReceiptText size={17} />
              </button>
            </>
          ) : (
            <button
              className="op-link"
              onClick={() =>
                setReceipt({
                  title: 'Buyer payment receipt',
                  entries: [
                    ['Reference', idOf(r)],
                    ['Buyer', r.buyer],
                    ['Date', dateLabel(r.date)],
                    ['Amount received', money(r.amount)],
                    ['Payment method', r.method],
                  ],
                })
              }
            >
              Receipt
            </button>
          )
        }
      />
      {modal === 'sale' && (
        <RecordForm
          title="Record milk sale"
          fields={fields}
          path="/sales"
          transform={salePayload}
          close={() => setModal('')}
          saved={done}
          preview={(v) => {
            const a = total(v);
            return a == null ? null : (
              <p className="op-estimate">
                Sale amount <strong>{money(a)}</strong> · Remaining due{' '}
                <strong>{money(a - Number(v.received || 0))}</strong>
              </p>
            );
          }}
        />
      )}
      {modal === 'receive' && (
        <RecordForm
          title={'Receive payment from ' + sale.buyer}
          fields={[
            dateField,
            { ...amount, max: sale.due, value: sale.due },
            { ...methodField, value: 'Cash' },
            notesField,
          ]}
          path="/buyer-payments"
          transform={(v) => trimData({ ...v, saleId: idOf(sale) })}
          close={() => setModal('')}
          saved={done}
          confirmText={(v) =>
            'Record ' +
            money(v.amount) +
            ' received from ' +
            sale.buyer +
            ' by ' +
            v.method +
            '?'
          }
        />
      )}
      {receipt && <Receipt {...receipt} close={() => setReceipt(null)} />}
    </>
  );
}
export function Waste() {
  const addNew = new URLSearchParams(useLocation().search).get('new') === '1';
  const [filters, setFilters] = useState({ from: today(), to: today() });
  const waste = useResource('/waste', filters);
  const totals = useResource('/summary', filters);
  const [modal, setModal] = useState(addNew);
  const [message, setMessage] = useState('');
  const s = totals.data;
  return (
    <>
      <Heading
        title="Milk waste"
        subtitle="Record losses and milk rejected before collection."
      >
        <Action onClick={() => setModal(true)}>Record waste</Action>
      </Heading>
      <Notice>{message}</Notice>
      {s && (
        <Metrics
          items={[
            ['Wasted from stock', litres(s.wasted)],
            ['Rejected before collection', litres(s.rejected)],
            [
              'Estimated stock loss',
              money(s.wasteCost ?? sum(waste.rows, 'loss')),
            ],
            ['Stock wasted', Number(s.wastePercent || 0).toFixed(2) + '%'],
          ]}
        />
      )}
      <Notice error={totals.error} />
      <LedgerTable
        title="Milk wastage"
        resource={waste}
        columns={wasteColumns}
        filters={filters}
        setFilters={setFilters}
        shift
        empty="No milk losses in this period."
      />
      {s && (
        <p className="op-help">
          Waste percentage uses stock wasted divided by opening stock, milk
          received, and positive adjustments ({litres(s.wasteBase)}).
        </p>
      )}
      {modal && (
        <RecordForm
          title="Record milk loss"
          fields={[
            dateField,
            shiftField,
            quantityField,
            {
              name: 'source',
              label: 'Where was the milk lost?',
              required: true,
              value: 'stock',
              options: [
                ['stock', 'After it entered stock'],
                ['rejected', 'Rejected before collection'],
              ],
            },
            {
              name: 'reason',
              label: 'Reason',
              required: true,
              options: [
                'Spoiled Milk',
                'Spillage',
                'Transport Loss',
                'Quality Rejection',
                'Other',
              ],
            },
            notesField,
          ]}
          path="/waste"
          transform={({ source, ...v }) =>
            trimData({ ...v, rejected: source === 'rejected' })
          }
          close={() => setModal(false)}
          saved={() => {
            setModal(false);
            setMessage('Milk loss saved.');
            waste.reload();
            totals.reload();
          }}
        />
      )}
    </>
  );
}
async function attachmentValue(file) {
  if (!file) return undefined;
  if (
    file.size > 500000 ||
    !['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)
  )
    throw new Error('Choose a PDF, PNG, or JPG up to 500 KB.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('The receipt could not be read.'));
    reader.readAsDataURL(file);
  });
}
export function Finance() {
  const [filters, setFilters] = useState({
    from: today().slice(0, 7) + '-01',
    to: today(),
  });
  const data = useResource('/finance', filters);
  const totals = useResource('/summary', filters);
  const [type, setType] = useState('');
  const [notice, setNotice] = useState('');
  const s = totals.data;
  return (
    <>
      <Heading
        title="Income & expenses"
        subtitle="Review sales, milk purchase costs, and other business entries."
      >
        <Action
          secondary
          icon={ArrowDownToLine}
          onClick={() => setType('income')}
        >
          Add income
        </Action>
        <Action icon={ArrowUpRight} onClick={() => setType('expense')}>
          Add expense
        </Action>
      </Heading>
      <Notice>{notice}</Notice>
      {s && (
        <Metrics
          items={[
            ['Sales revenue', money(s.sales)],
            ['Operating expenses', money(s.expenses)],
            ['Cash received', money(s.cashReceived)],
            ['Cash paid', money(s.cashPaid)],
          ]}
        />
      )}
      <LedgerTable
        resource={data}
        columns={financeColumns}
        title="Income and expenses"
        filters={filters}
        setFilters={setFilters}
        actions={(r) =>
          r.attachment &&
          /^data:(image\/(jpeg|png)|application\/pdf);base64,/.test(
            r.attachment,
          ) ? (
            <a
              className="op-link"
              href={r.attachment}
              download={
                'Receipt-' +
                idOf(r) +
                '.' +
                (r.attachment.startsWith('data:application')
                  ? 'pdf'
                  : r.attachment.startsWith('data:image/png')
                    ? 'png'
                    : 'jpg')
              }
            >
              Receipt file
            </a>
          ) : (
            '—'
          )
        }
      />
      {type && (
        <RecordForm
          title={
            type === 'income' ? 'Add other income' : 'Add operating expense'
          }
          fields={[
            dateField,
            {
              name: 'category',
              label: 'Category',
              required: true,
              options: type === 'income' ? ['Other Income'] : expenseCategories,
              value: type === 'income' ? 'Other Income' : '',
            },
            amount,
            { ...methodField, value: 'Cash' },
            {
              name: 'description',
              label: 'Description',
              required: true,
              maxLength: 500,
              wide: true,
            },
            {
              name: 'attachment',
              label: 'Receipt (optional)',
              type: 'file',
              accept: '.pdf,.jpg,.jpeg,.png',
              wide: true,
              help: 'PDF, JPG, or PNG up to 500 KB.',
            },
          ]}
          path="/finance"
          transform={async (v) =>
            trimData({
              ...v,
              type,
              attachment: await attachmentValue(v.attachment?.[0]),
            })
          }
          close={() => setType('')}
          saved={() => {
            setType('');
            setNotice('Financial entry saved.');
            data.reload();
            totals.reload();
          }}
        />
      )}
    </>
  );
}
