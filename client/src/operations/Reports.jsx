import React, { useState } from 'react';
import { Files } from 'lucide-react';
import {
  DataState,
  Exports,
  Field,
  Filters,
  Grid,
  Heading,
  SearchBox,
  col,
  matches,
} from './Parts.jsx';
import { milkColumns } from './Collections.jsx';
import {
  financeColumns,
  saleColumns,
  stockColumns,
  wasteColumns,
} from './Ledgers.jsx';
import { statementColumns } from './Payments.jsx';
import { dateLabel, dateRange, litres, money, useResource } from './data.js';

const detail = [
  ['collections', 'Daily milk collection', '/collections'],
  ['morning', 'Morning collection', '/collections'],
  ['evening', 'Evening collection', '/collections'],
  ['memberMilk', 'Member-wise milk', '/collections'],
  ['statements', 'Payment cycles', '/statements'],
  ['paid', 'Paid members', '/payments'],
  ['due', 'Due members', '/statements'],
  ['active', 'Active members', '/members'],
  ['inactive', 'Inactive members', '/members'],
  ['sales', 'Milk sales', '/sales'],
  ['stock', 'Milk stock', '/stock'],
  ['waste', 'Milk wastage', '/waste'],
  ['expense', 'Expenses', '/finance'],
  ['income', 'Income', '/finance'],
  ['profit', 'Profit and loss', '/summary'],
];
const memberColumns = [
  col('Member ID', 'memberCode'),
  col('Name', 'name'),
  col('Joined', 'joinedOn', dateLabel),
  col('Last milk', 'lastMilkDate', dateLabel),
  col('Status', 'status'),
];
const groupColumns = [
  col('Member ID', 'memberCode'),
  col('Member', 'memberName'),
  col('Morning milk', 'morning', litres),
  col('Evening milk', 'evening', litres),
  col('Total milk', 'quantity', litres),
  col('Milk amount', 'amount', money),
];
const profitColumns = [col('Item', 'label'), col('Amount', 'value', money)];
const profitFields = [
  ['Milk sales revenue', 'sales'],
  ['Cost of milk sold', 'costOfSales'],
  ['Milk wastage cost', 'wasteCost'],
  ['Operating expenses', 'expenses'],
  ['Cost of stock removed by adjustment', 'adjustmentCost'],
  ['Other income', 'otherIncome'],
  ['Estimated net profit / loss', 'profit'],
  ['Outstanding farmer payments', 'due'],
  ['Outstanding buyer payments', 'buyerDue'],
];
const memberReports = [
  'collections',
  'morning',
  'evening',
  'memberMilk',
  'statements',
  'paid',
  'due',
];
function aggregateMilk(rows) {
  const members = new Map();
  for (const row of rows) {
    const agg = members.get(row.memberId) || {
      memberCode: row.memberCode,
      memberName: row.memberName,
      morning: 0,
      evening: 0,
      amount: 0,
    };
    agg[row.shift] += Math.round(row.quantity * 1000);
    agg.amount += Math.round(row.amount * 100);
    members.set(row.memberId, agg);
  }
  return [...members.values()]
    .map((r) => ({
      ...r,
      morning: r.morning / 1000,
      evening: r.evening / 1000,
      quantity: (r.morning + r.evening) / 1000,
      amount: r.amount / 100,
    }))
    .sort((a, b) => a.memberCode.localeCompare(b.memberCode));
}
function results(kind, data) {
  const rows = data.rows;
  switch (kind) {
    case 'active':
      return [memberColumns, rows.filter((m) => m.status === 'Active')];
    case 'inactive':
      return [memberColumns, rows.filter((m) => m.status !== 'Active')];
    case 'collections':
    case 'morning':
    case 'evening':
      return [milkColumns, rows];
    case 'memberMilk':
      return [groupColumns, aggregateMilk(rows)];
    case 'statements':
      return [statementColumns, rows];
    case 'due':
      return [statementColumns, rows.filter((r) => r.due > 0)];
    case 'paid': {
      const byMember = new Map();
      for (const payment of rows) {
        const row = byMember.get(payment.memberId) || {
          memberName: payment.memberName,
          memberCode: payment.memberCode,
          count: 0,
          paise: 0,
          lastDate: payment.date,
        };
        row.count += 1;
        row.paise += Math.round(payment.amount * 100);
        if (payment.date > row.lastDate) row.lastDate = payment.date;
        byMember.set(payment.memberId, row);
      }
      const columns = [
        col('Member ID', 'memberCode'),
        col('Member', 'memberName'),
        col('Payments', 'count'),
        col('Amount paid', 'paid', money),
        col('Last payment', 'lastDate', dateLabel),
      ];
      return [
        columns,
        [...byMember.values()].map((r) => ({ ...r, paid: r.paise / 100 })),
      ];
    }
    case 'waste':
      return [wasteColumns, rows];
    case 'stock':
      return [stockColumns, rows];
    case 'sales':
      return [saleColumns, rows];
    case 'income':
    case 'expense':
      return [financeColumns, rows.filter((r) => r.type === kind)];
    case 'profit':
      return [
        profitColumns,
        data.data
          ? profitFields.map(([label, key]) => ({
              label,
              value: data.data[key],
            }))
          : [],
      ];
    default:
      return [[], []];
  }
}
export function Reports() {
  const [kind, setKind] = useState('collections'),
    [period, setPeriod] = useState('day'),
    [filters, setFilters] = useState(() => dateRange('day')),
    [search, setSearch] = useState('');
  const [, title, path] = detail.find((r) => r[0] === kind);
  const membersEnabled = memberReports.includes(kind);
  const usesDate = !['active', 'inactive'].includes(kind);
  const members = useResource('/members', {}, membersEnabled);
  const params = usesDate
    ? {
        from: filters.from,
        to: filters.to,
        ...(membersEnabled ? { memberId: filters.memberId } : {}),
        ...(['morning', 'evening'].includes(kind) ? { shift: kind } : {}),
      }
    : {};
  // Include each farmer once for outstanding balances at the end of the selected period.
  if (kind === 'due') {
    params.to = params.to || dateRange('day').to;
    params.from = params.to;
  }
  const data = useResource(path, params);
  const [columns, all] = results(kind, data);
  const rows = all.filter((r) => matches(r, columns, search));
  const update = (updater) => {
    const next = typeof updater === 'function' ? updater(filters) : updater;
    if (next.from !== filters.from || next.to !== filters.to)
      setPeriod('custom');
    setFilters(next);
  };
  const exportTitle =
    title +
    (usesDate
      ? ' ' + dateLabel(filters.from) + ' to ' + dateLabel(filters.to)
      : '');
  return (
    <>
      <Heading
        title="Reports"
        subtitle="Choose a report and a period to view, print, or download your records."
      />
      <section className="panel op-card op-report-controls">
        <div className="op-section-head">
          <Files size={20} />
          <h2>Choose report</h2>
        </div>
        <div className="op-report-choice">
          <Field label="Report">
            <select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value);
                setSearch('');
              }}
            >
              {detail.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          {usesDate && (
            <Field label="Period">
              <select
                value={period}
                onChange={(e) => {
                  const next = e.target.value;
                  setPeriod(next);
                  if (next !== 'custom')
                    setFilters({ ...filters, ...dateRange(next) });
                }}
              >
                {[
                  ['day', 'Today'],
                  ['week', 'This week'],
                  ['month', 'This month'],
                  ['year', 'This year'],
                  ['custom', 'Custom dates'],
                ].map(([id, label]) => (
                  <option value={id} key={id}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
        {usesDate && (
          <Filters
            filters={filters}
            setFilters={update}
            members={membersEnabled ? members.rows : undefined}
          />
        )}
      </section>
      <section className="panel op-card">
        <h2>{title}</h2>
        {kind === 'profit' && (
          <p className="op-help">
            Management estimate. Milk sold and wasted uses the average stock
            cost at each movement. Outstanding balances are shown separately.
          </p>
        )}
        {kind === 'due' && (
          <p className="op-help">
            Outstanding balance for each member at the end of the selected
            period.
          </p>
        )}
        {kind === 'paid' && (
          <p className="op-help">
            Amounts actually paid to each member during this period.
          </p>
        )}
        {!usesDate && <p className="op-help">Current membership status.</p>}
        <div className="op-tools">
          <SearchBox value={search} setValue={setSearch} />
          <Exports title={exportTitle} columns={columns} rows={rows} />
        </div>
        <DataState resource={data}>
          <Grid
            columns={columns}
            rows={rows}
            empty="No records match this report."
          />
        </DataState>
      </section>
    </>
  );
}
