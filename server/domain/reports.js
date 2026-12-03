import mongoose from 'mongoose';
import { Member, getSettings, memberStatus } from '../core/models.js';
import {
  Collection,
  Payment,
  Correction,
  Sale,
  BuyerPayment,
  Finance,
  Movement,
  Waste,
} from './models.js';
import { showCollection, showFinance } from './format.js';
import { effectiveRate } from './ledger.js';
import { today, dayPlus, cycle } from './math.js';

const sum = (rows, field) =>
  rows.reduce((result, row) => result + (row[field] || 0), 0);
async function total(Model, filter, field, session) {
  const [row] = await Model.aggregate([
    { $match: filter },
    { $group: { _id: null, value: { $sum: '$' + field } } },
  ]).session(session);
  return row?.value || 0;
}
export async function summary(filters, user, session) {
  const to = filters.to ?? today(),
    from = filters.from ?? to;
  const settings = await getSettings(session);
  const oid = filters.memberId
    ? new mongoose.Types.ObjectId(filters.memberId)
    : null;
  const owner = oid ? { memberId: oid } : {};
  const scoped = !!oid;
  const period = { date: { $gte: from, $lte: to } };
  const until = { date: { $lte: to } };
  const chartStart = filters.from || dayPlus(to, -6);
  const chartQuery = { date: { $gte: chartStart, $lte: to } };
  const range = (rows) => rows.filter((r) => r.date >= from && r.date <= to);
  const members = await Member.find({
    joinedOn: { $lte: to },
    ...(oid ? { _id: oid } : {}),
  })
    .select('name memberCode joinedOn lastMilkDate suspended')
    .session(session)
    .lean();
  const collections = await Collection.find({ ...owner, ...chartQuery })
    .sort({ date: -1, createdAt: -1 })
    .session(session)
    .lean();
  const entries = range(collections);
  const daily = collections.filter((row) => row.date === to);
  if (to < today()) {
    const history = await Collection.aggregate([
      { $match: { ...owner, ...until } },
      { $group: { _id: '$memberId', date: { $max: '$date' } } },
    ]).session(session);
    const byMember = new Map(history.map((h) => [String(h._id), h.date]));
    for (const m of members)
      m.lastMilkDate = byMember.get(String(m._id)) || null;
  }
  const active = members.filter(
    (member) => memberStatus(member, settings, to) === 'Active',
  );
  const seen = new Set(daily.map((r) => String(r.memberId) + '/' + r.shift));
  const missing = active.flatMap((m) =>
    ['morning', 'evening']
      .filter((s) => !seen.has(String(m._id) + '/' + s))
      .map((shift) => ({
        memberId: String(m._id),
        memberCode: m.memberCode,
        memberName: m.name,
        shift,
      })),
  );
  const series = new Map();
  const monthly = Date.parse(to) - Date.parse(chartStart) > 86400000 * 740;
  function bucket(date) {
    const key = monthly ? date.slice(0, 7) + '-01' : date;
    if (!series.has(key))
      series.set(key, {
        date: key,
        morning: 0,
        evening: 0,
        quantity: 0,
        sales: 0,
        expenses: 0,
        paid: 0,
      });
    return series.get(key);
  }
  for (let date = chartStart; date <= to;) {
    bucket(date);
    date = monthly
      ? new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7), 1))
          .toISOString()
          .slice(0, 10)
      : dayPlus(date, 1);
  }
  for (const entry of collections) {
    const b = bucket(entry.date);
    b[entry.shift] += entry.ml;
    b.quantity += entry.ml;
  }
  const boundaries = cycle(to, settings);
  const recent = await Collection.find({ ...owner, ...until })
    .sort({ date: -1, createdAt: -1 })
    .limit(10)
    .session(session)
    .lean();
  const result = {
    from,
    to,
    totalMembers: members.length,
    activeMembers: active.length,
    inactiveMembers: members.length - active.length,
    morning:
      sum(
        entries.filter((r) => r.shift === 'morning'),
        'ml',
      ) / 1000,
    evening:
      sum(
        entries.filter((r) => r.shift === 'evening'),
        'ml',
      ) / 1000,
    quantity: sum(entries, 'ml') / 1000,
    missing: user.role === 'member' ? [] : missing,
    recent: recent.map(showCollection),
    periodMilkAmount: sum(entries, 'amountPaise') / 100,
    cycleStart: boundaries.start,
    cycleEnd: boundaries.end,
    series: [],
  };
  const isFinance = user.role === 'admin' || user.role === 'member';
  if (isFinance) {
    const lifetime = { ...owner, ...until };
    const gross = await total(Collection, lifetime, 'amountPaise', session);
    if (user.role === 'member')
      result.totalSupplied =
        (await total(Collection, lifetime, 'ml', session)) / 1000;
    const credits = await total(
      Correction,
      { ...lifetime, direction: 'credit' },
      'amountPaise',
      session,
    );
    const deductions = await total(
      Correction,
      { ...lifetime, direction: 'deduction' },
      'amountPaise',
      session,
    );
    const paid = await total(Payment, lifetime, 'amountPaise', session);
    Object.assign(result, {
      payable: (gross + credits - deductions) / 100,
      paid: paid / 100,
      due: (gross + credits - deductions - paid) / 100,
    });
    const payments = await Payment.find({ ...owner, ...chartQuery })
      .select('date amountPaise')
      .session(session)
      .lean();
    for (const p of payments) bucket(p.date).paid += p.amountPaise;
    result.periodPaid = sum(range(payments), 'amountPaise') / 100;
  }
  if (user.role !== 'member') {
    const rate = await effectiveRate(to, session);
    Object.assign(result, {
      purchaseRate: rate?.method === 'fixed' ? rate.purchasePaise / 100 : null,
      sellingRate: rate ? rate.sellingPaise / 100 : null,
      pricingMethod: rate?.method || null,
    });
  }
  if (!scoped && (user.role === 'admin' || user.canWaste || user.canSell)) {
    const stockAt = (condition) =>
      Movement.findOne({ date: condition })
        .sort({ date: -1, sequence: -1, _id: -1 })
        .session(session)
        .lean();
    const opening = await stockAt({ $lt: from }),
      closing = await stockAt({ $lte: to });
    const moves = await Movement.find(period).session(session).lean();
    const stockByType = (type) => moves.filter((m) => m.type === type);
    const received = sum(stockByType('collection'), 'ml');
    const gains = sum(
      stockByType('adjustment').filter((m) => m.direction === 'in'),
      'ml',
    );
    const losses = stockByType('adjustment').filter(
      (m) => m.direction === 'out',
    );
    const waste = sum(stockByType('waste'), 'ml'),
      wasteBase = (opening?.balanceMl || 0) + received + gains;
    const wastage = await Waste.find({ ...period, rejected: true })
      .select('ml')
      .session(session)
      .lean();
    Object.assign(result, {
      openingStock: (opening?.balanceMl || 0) / 1000,
      stock: (closing?.balanceMl || 0) / 1000,
      rejected: sum(wastage, 'ml') / 1000,
      wasted: waste / 1000,
      wasteBase: wasteBase / 1000,
      wastePercent: wasteBase ? (100 * waste) / wasteBase : 0,
      dispatched: sum(stockByType('dispatch'), 'ml') / 1000,
      adjustments: (gains - sum(losses, 'ml')) / 1000,
      directSold: sum(stockByType('sale'), 'ml') / 1000,
    });
    const sales = await Sale.find(chartQuery)
      .select('date ml amountPaise dispatchId')
      .session(session)
      .lean();
    const periodSales = range(sales);
    result.sold = sum(periodSales, 'ml') / 1000;
    if (user.role === 'admin') {
      const costs = await Movement.find({
        _id: { $in: periodSales.map((s) => s.dispatchId || s._id) },
      })
        .select('cost')
        .session(session)
        .lean();
      const manual = await Finance.find(chartQuery)
        .select('date type amountPaise')
        .session(session)
        .lean();
      const expenses = manual.filter((x) => x.type === 'expense'),
        income = manual.filter((x) => x.type === 'income');
      const revenue = sum(periodSales, 'amountPaise'),
        costOfSales = sum(costs, 'cost'),
        wasteCost = sum(stockByType('waste'), 'cost');
      const op = sum(range(expenses), 'amountPaise'),
        other = sum(range(income), 'amountPaise'),
        loss = sum(losses, 'cost');
      for (const sale of sales) bucket(sale.date).sales += sale.amountPaise;
      for (const expense of expenses)
        bucket(expense.date).expenses += expense.amountPaise;
      const accrued = await total(Sale, until, 'amountPaise', session);
      const allExpenses = await total(
        Finance,
        { ...until, type: 'expense' },
        'amountPaise',
        session,
      );
      const collected = await total(
        BuyerPayment,
        until,
        'amountPaise',
        session,
      );
      const periodBuyer = await total(
        BuyerPayment,
        period,
        'amountPaise',
        session,
      );
      Object.assign(result, {
        sales: revenue / 100,
        totalSales: accrued / 100,
        totalExpenses: allExpenses / 100,
        expenses: op / 100,
        otherIncome: other / 100,
        costOfSales: costOfSales / 100,
        wasteCost: wasteCost / 100,
        adjustmentCost: loss / 100,
        profit: (revenue + other - costOfSales - wasteCost - op - loss) / 100,
        buyerDue: (accrued - collected) / 100,
        stockValue: (closing?.balanceValue || 0) / 100,
        cashReceived: (periodBuyer + other) / 100,
        cashPaid: (Math.round(result.periodPaid * 100) + op) / 100,
      });
    }
  }
  result.series = [...series.values()].map((p) => ({
    date: p.date,
    morning: p.morning / 1000,
    evening: p.evening / 1000,
    quantity: p.quantity / 1000,
    ...(isFinance ? { paid: p.paid / 100 } : {}),
    ...(user.role === 'admin'
      ? { sales: p.sales / 100, expenses: p.expenses / 100 }
      : {}),
  }));
  return result;
}
export async function financeRows(filter) {
  const cashEntries = await Finance.find(filter).lean();
  const collections = await Collection.find(filter)
    .select('date memberName amountPaise')
    .lean();
  const sales = await Sale.find(filter).select('date buyer amountPaise').lean();
  const rows = cashEntries.map(showFinance);
  for (const r of collections)
    rows.push({
      id: String(r._id),
      date: r.date,
      type: 'expense',
      category: 'Farmer Milk Purchase',
      amount: r.amountPaise / 100,
      method: 'Accrued',
      description: r.memberName,
      derived: true,
    });
  for (const r of sales)
    rows.push({
      id: String(r._id),
      date: r.date,
      type: 'income',
      category: 'Milk Sales',
      amount: r.amountPaise / 100,
      method: 'Accrued',
      description: r.buyer,
      derived: true,
    });
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}
