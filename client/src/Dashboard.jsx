import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays,
  Milk,
  Sunrise,
  Moon,
  Warehouse,
  UsersRound,
  Wallet,
  ShoppingBasket,
  Droplets,
  ChartColumn,
  UserRoundPlus,
  ClipboardList,
  ChevronRight,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { useAuth } from './auth';
import { api, money, number, dateText, errorText } from './api';
const metrics = {
  quantity: {
    label: 'Milk collection',
    unit: 'L',
    colors: ['#278663', '#c88634'],
    keys: ['morning', 'evening'],
    names: ['Morning', 'Evening'],
  },
  paid: {
    label: 'Payments',
    unit: 'INR',
    colors: ['#28795b'],
    keys: ['paid'],
    names: ['Paid'],
  },
  sales: {
    label: 'Milk sales',
    unit: 'INR',
    colors: ['#307c8b'],
    keys: ['sales'],
    names: ['Sales'],
  },
  expenses: {
    label: 'Expenses',
    unit: 'INR',
    colors: ['#b17b38'],
    keys: ['expenses'],
    names: ['Expenses'],
  },
};
function CollectionChart({ series, admin }) {
  const [type, setType] = useState('quantity');
  const def = metrics[type];
  return (
    <section className="panel chart-panel">
      <div className="section-line">
        <div>
          <h2>Weekly activity</h2>
          <p className="muted">Last 7 days</p>
        </div>
        {admin && (
          <select
            aria-label="Chart measure"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            {Object.entries(metrics).map(([id, m]) => (
              <option value={id} key={id}>
                {m.label}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="chart-legend">
        {def.keys.map((k, i) => (
          <span key={k}>
            <i style={{ background: def.colors[i] }} />
            {def.names[i]}
          </span>
        ))}
        <small>{def.unit === 'L' ? 'Litres' : 'Rupees'}</small>
      </div>
      <div
        className="chart-canvas"
        role="img"
        aria-label={
          def.label +
          ' by day. ' +
          (series || [])
            .map(
              (row) =>
                dateText(row.date) +
                ' ' +
                def.keys
                  .map((k, i) => def.names[i] + ' ' + number(row[k]))
                  .join(', '),
            )
            .join('. ')
        }
      >
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={series || []}
            margin={{ top: 8, right: 10, left: -17, bottom: 0 }}
          >
            <defs>
              {def.keys.map((k, i) => (
                <linearGradient
                  key={k}
                  id={'fill-' + k}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop
                    offset="0%"
                    stopColor={def.colors[i]}
                    stopOpacity=".21"
                  />
                  <stop
                    offset="100%"
                    stopColor={def.colors[i]}
                    stopOpacity=".015"
                  />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid
              stroke="#e5ebe7"
              vertical={false}
              strokeDasharray="3 4"
            />
            <XAxis
              dataKey="date"
              tickFormatter={(s) =>
                new Date(s + 'T12:00:00+05:30').toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  timeZone: 'Asia/Kolkata',
                })
              }
              axisLine={false}
              tickLine={false}
              tickMargin={10}
              tick={{ fontSize: 12, fill: '#596e64' }}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 12, fill: '#596e64' }}
            />
            <Tooltip
              labelFormatter={dateText}
              formatter={(value, label) => [
                def.unit === 'L' ? number(value) + ' L' : money(value),
                label,
              ]}
            />
            {def.keys.map((key, i) => (
              <Area
                key={key}
                dataKey={key}
                name={def.names[i]}
                type="monotone"
                stroke={def.colors[i]}
                fill={'url(#fill-' + key + ')'}
                strokeWidth={2.7}
                isAnimationActive={false}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
function Card({ icon: Icon, tint, title, value, detail, url }) {
  return (
    <Link to={url} className="stat-card panel">
      <div className="stat-title">
        <span className={'tile-icon ' + tint}>
          <Icon size={19} />
        </span>
        <span>{title}</span>
      </div>
      <strong>{value}</strong>
      <small>{detail}</small>
    </Link>
  );
}
function KV({ pairs }) {
  return (
    <dl className="kv">
      {pairs.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
export default function Dashboard() {
  const { user } = useAuth();
  const admin = user.role === 'admin',
    member = user.role === 'member';
  const [summary, setSummary] = useState(null),
    [error, setError] = useState(''),
    [epoch, setEpoch] = useState(0);
  useEffect(() => {
    let alive = true,
      pending = false;
    async function refresh() {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      try {
        const { data } = await api.get('/summary');
        if (alive) {
          setSummary(data);
          setError('');
        }
      } catch (err) {
        if (alive) setError(errorText(err));
      } finally {
        pending = false;
      }
    }
    refresh();
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [epoch, user.id]);
  const actionItems = member
    ? [
        [ClipboardList, 'My milk', '/records'],
        [Wallet, 'My payments', '/payments'],
      ]
    : [
        [Milk, 'Add milk', '/add-milk'],
        ...(admin ? [[UserRoundPlus, 'Add member', '/members?new=1']] : []),
        ...(admin || user.canSell
          ? [[ShoppingBasket, 'Record sale', '/sales?new=1']]
          : []),
        ...(admin || user.canWaste
          ? [[Droplets, 'Record waste', '/waste?new=1']]
          : []),
        ...(admin
          ? [
              [Wallet, 'Make payment', '/payments?new=1'],
              [ChartColumn, 'View reports', '/reports'],
            ]
          : []),
      ];
  return (
    <div className="dashboard">
      <div className="page-head">
        <div>
          <div className="eyeline">
            <span className="short-line" />
            {member ? 'Member workspace' : 'Society workspace'}
          </div>
          <h1>{member ? 'My dashboard' : 'Dairy overview'}</h1>
          <p>
            {member
              ? 'Your milk deliveries and payments.'
              : admin
                ? 'Today’s collections, stock and payments.'
                : 'Today’s milk deliveries and collection tasks.'}
          </p>
        </div>
        <div className="date-chip">
          <CalendarDays size={16} />
          {new Intl.DateTimeFormat('en-GB', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            timeZone: 'Asia/Kolkata',
          }).format(new Date())}
        </div>
      </div>
      {error ? (
        <div className="notice error" role="alert">
          {error}{' '}
          <button className="text-button" onClick={() => setEpoch(epoch + 1)}>
            Try again
          </button>
        </div>
      ) : !summary ? (
        <div className="panel loading" role="status">
          Loading dairy records…
        </div>
      ) : (
        <>
          <div className="milk-hero">
            <div className="hero-art" />
            <div className="hero-text">
              <h2>
                <Milk size={17} />
                {member ? 'My milk today' : 'Milk collected today'}
              </h2>
              <div className="hero-amount">
                {number(summary.quantity)} <span>litres</span>
              </div>
              <div className="shift-pills">
                <span>
                  <Sunrise size={16} /> Morning{' '}
                  <b>{number(summary.morning)} L</b>
                </span>
                <span>
                  <Moon size={15} /> Evening <b>{number(summary.evening)} L</b>
                </span>
              </div>
            </div>
          </div>
          <div className="stats-grid">
            {member ? (
              <>
                <Card
                  icon={Milk}
                  tint="blue"
                  title="Total milk supplied"
                  value={number(summary.totalSupplied) + ' L'}
                  detail="All deliveries to date"
                  url="/records"
                />
                <Card
                  icon={Milk}
                  tint="green"
                  title="Milk amount today"
                  value={money(summary.periodMilkAmount)}
                  detail="Value of today’s milk"
                  url="/records"
                />
                <Card
                  icon={Wallet}
                  tint="amber"
                  title="Amount due"
                  value={money(summary.due)}
                  detail="Your outstanding payment"
                  url="/payments"
                />
                <Card
                  icon={Wallet}
                  tint="blue"
                  title="Amount paid"
                  value={money(summary.paid)}
                  detail="All payments to date"
                  url="/payments"
                />
              </>
            ) : (
              <>
                <Card
                  icon={UsersRound}
                  tint="green"
                  title="Total members"
                  value={number(summary.totalMembers)}
                  detail={
                    number(summary.activeMembers) +
                    ' active · ' +
                    number(summary.inactiveMembers) +
                    ' inactive'
                  }
                  url="/members"
                />
                {admin && (
                  <Card
                    icon={Warehouse}
                    tint="blue"
                    title="Available stock"
                    value={number(summary.stock) + ' L'}
                    detail="Current milk balance"
                    url="/stock"
                  />
                )}
                {admin && (
                  <Card
                    icon={Wallet}
                    tint="amber"
                    title="Farmer dues"
                    value={money(summary.due)}
                    detail="Outstanding payments"
                    url="/payments"
                  />
                )}
                {(admin || user.canSell) && (
                  <Card
                    icon={ShoppingBasket}
                    tint="mauve"
                    title="Milk sold today"
                    value={number(summary.sold) + ' L'}
                    detail={
                      admin
                        ? money(summary.sales) + ' in sales'
                        : 'Recorded sales'
                    }
                    url="/sales"
                  />
                )}
              </>
            )}
          </div>
          <div className="dashboard-mid">
            <CollectionChart series={summary.series} admin={admin} />
            <section className="panel action-panel">
              <h2>Quick actions</h2>
              <p className="muted">Daily tasks</p>
              <div className="action-grid">
                {actionItems.map(([Icon, label, url]) => (
                  <Link key={label} to={url}>
                    <Icon size={20} strokeWidth={1.75} />
                    <span>{label}</span>
                  </Link>
                ))}
              </div>
            </section>
          </div>
          <section className="panel recent-panel">
            <div className="section-line">
              <h2>Recent collections</h2>
              <Link className="plain-link" to="/records">
                View records <ChevronRight size={15} />
              </Link>
            </div>
            {summary.recent?.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{member ? 'Date' : 'Member'}</th>
                      {!member && <th>Date</th>}
                      <th>Shift</th>
                      <th>Quantity</th>
                      <th>FAT</th>
                      <th>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.recent.slice(0, 5).map((row) => (
                      <tr key={row.id || row._id}>
                        <td>
                          <b>{member ? dateText(row.date) : row.memberName}</b>
                          {!member && <small>{row.memberCode}</small>}
                        </td>
                        {!member && <td>{dateText(row.date)}</td>}
                        <td>
                          <span className={'shift ' + row.shift}>
                            {row.shift === 'morning' ? (
                              <Sunrise size={13} />
                            ) : (
                              <Moon size={13} />
                            )}{' '}
                            {row.shift}
                          </span>
                        </td>
                        <td>{number(row.quantity)} L</td>
                        <td>{number(row.fat)}%</td>
                        <td>{money(row.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="empty">No milk has been recorded yet.</p>
            )}
          </section>
          {admin && (
            <div className="detail-grid">
              <section className="panel">
                <h2>Financial summary</h2>
                <KV
                  pairs={[
                    ['Total payable', money(summary.payable)],
                    ['Total paid', money(summary.paid)],
                    ['Total milk sales revenue', money(summary.totalSales)],
                    [
                      'Operating expenses to date',
                      money(summary.totalExpenses),
                    ],
                    ['Operating expenses today', money(summary.expenses)],
                    ['Estimated profit / loss today', money(summary.profit)],
                    ['Buyer dues', money(summary.buyerDue)],
                  ]}
                />
              </section>
              <section className="panel">
                <h2>Milk and rates today</h2>
                <KV
                  pairs={[
                    ['Opening stock', number(summary.openingStock) + ' L'],
                    ['Wasted milk', number(summary.wasted) + ' L'],
                    [
                      'Purchase rate',
                      summary.purchaseRate != null
                        ? money(summary.purchaseRate) + '/L'
                        : 'See rate rules',
                    ],
                    [
                      'Selling rate',
                      summary.sellingRate != null
                        ? money(summary.sellingRate) + '/L'
                        : 'Set a rate',
                    ],
                  ]}
                />
                <Link to="/rates" className="plain-link">
                  View milk rates <ChevronRight size={15} />
                </Link>
              </section>
            </div>
          )}
          {!member && (
            <section className="panel">
              <div className="section-line">
                <h2>Missing collections</h2>
                <span className="badge">{summary.missing?.length || 0}</span>
              </div>
              {summary.missing?.length ? (
                <details className="reminders">
                  <summary>Show members with a missing shift</summary>
                  <ul>
                    {summary.missing.map((r) => (
                      <li key={r.memberId + r.shift}>
                        {r.memberName} · {r.memberCode} · {r.shift}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : (
                <p className="muted">No missing shifts to show.</p>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
