import mongoose from 'mongoose';
import { z } from 'zod';
import { getSettings, Member } from '../core/models.js';
import {
  Payment,
  Closed,
  Correction,
  Movement,
  Sale,
  BuyerPayment,
  Waste,
  Finance,
} from './models.js';
import {
  objectId,
  postingDate,
  shift,
  litres,
  positiveMoney,
  price,
  money,
  method,
  note,
  reason,
  today,
  cycle,
  rounded,
  problem,
} from './math.js';
import {
  showBuyerPayment,
  showCorrection,
  showFinance,
  showMove,
  showPayment,
  showSale,
  showWaste,
} from './format.js';
import { make, move, rebuildStock, effectiveRate } from './ledger.js';
import { statements, verifyFarmerBalance, openPeriod } from './statements.js';

async function owned(data, session) {
  const member = await Member.findById(data.memberId).session(session);
  if (!member) throw problem(404, 'Member was not found.');
  if (data.date < member.joinedOn)
    throw problem(422, 'The date is before the member joined.');
  return {
    memberId: member._id,
    memberName: member.name,
    memberCode: member.memberCode,
  };
}
const payout = z.object({
  memberId: objectId,
  date: postingDate,
  amount: positiveMoney,
  method,
  notes: note,
});
export async function payFarmer(body, { session, actor }) {
  const data = payout.parse(body);
  const owner = await owned(data, session);
  await openPeriod(data.memberId, data.date, session);
  const [statement] = await statements(
    { memberId: data.memberId, from: data.date, to: data.date },
    session,
  );
  const due = Math.round(statement.due * 100);
  if (data.amount > due) throw problem(409, 'Payment exceeds the amount due.');
  const record = await make(
    Payment,
    {
      ...owner,
      date: data.date,
      method: data.method,
      notes: data.notes,
      actor,
      start: statement.start,
      end: statement.end,
      amountPaise: data.amount,
      payablePaise: Math.round(statement.payable * 100),
      duePaise: due - data.amount,
      cycleMl: Math.round(statement.quantity * 1000),
    },
    session,
  );
  await verifyFarmerBalance(data.memberId, session);
  return showPayment(record);
}
export async function correctFarmer(body, { session, actor }) {
  const data = z
    .object({
      memberId: objectId,
      date: postingDate,
      amount: positiveMoney,
      reason,
      direction: z.enum(['deduction', 'credit']).default('deduction'),
    })
    .parse(body);
  const owner = await owned(data, session);
  await openPeriod(data.memberId, data.date, session);
  const row = await make(
    Correction,
    {
      ...owner,
      date: data.date,
      amountPaise: data.amount,
      direction: data.direction,
      reason: data.reason,
      actor,
    },
    session,
  );
  await verifyFarmerBalance(data.memberId, session);
  return showCorrection(row);
}
export async function closeCycle(body, { session, actor }) {
  const data = z.object({ memberId: objectId, date: postingDate }).parse(body);
  const boundaries = cycle(data.date, await getSettings(session));
  if (boundaries.end >= today())
    throw problem(422, 'Close a cycle after its final day.');
  await owned({ ...data, date: boundaries.end }, session);
  await openPeriod(data.memberId, boundaries.end, session);
  const [snapshot] = await statements(
    { memberId: data.memberId, from: boundaries.start, to: boundaries.end },
    session,
  );
  await make(
    Closed,
    { memberId: data.memberId, ...boundaries, snapshot, actor },
    session,
  );
  return { ...snapshot, closed: true };
}
const saleBody = z.object({
  date: postingDate,
  buyer: z.string().trim().min(1).max(120),
  quantity: litres,
  rate: price.nullish(),
  received: money.default(0),
  method,
  notes: note,
  dispatchId: objectId.nullish(),
});
export async function sell(body, ctx) {
  const { actor, session } = ctx;
  const data = saleBody.parse(body);
  const rate =
    data.rate ?? (await effectiveRate(data.date, session))?.sellingPaise;
  if (rate == null)
    throw problem(
      422,
      'Enter a selling rate or configure the rate for this date.',
    );
  const amount = rounded(data.quantity, rate, 1000);
  if (data.received > amount)
    throw problem(409, 'Amount received exceeds the sale total.');
  let dispatch;
  if (data.dispatchId) {
    dispatch = await Movement.findOne({
      _id: data.dispatchId,
      type: 'dispatch',
    }).session(session);
    if (
      !dispatch ||
      dispatch.linkedSaleId ||
      dispatch.date > data.date ||
      dispatch.ml !== data.quantity ||
      dispatch.buyer.toLowerCase() !== data.buyer.toLowerCase()
    )
      throw problem(
        409,
        'Choose an unbilled dispatch for the same buyer and quantity dated on or before the sale.',
      );
  }
  const record = await make(
    Sale,
    {
      date: data.date,
      buyer: data.buyer,
      ml: data.quantity,
      appliedPaise: rate,
      amountPaise: amount,
      initialPaise: data.received,
      method: data.method,
      notes: data.notes,
      actor,
      ...(dispatch ? { dispatchId: dispatch._id } : {}),
    },
    session,
  );
  if (dispatch)
    await Movement.updateOne(
      { _id: dispatch._id },
      { $set: { linkedSaleId: record._id } },
      { session },
    );
  else {
    await move(
      record._id,
      {
        date: data.date,
        type: 'sale',
        direction: 'out',
        ml: data.quantity,
        buyer: data.buyer,
      },
      ctx,
    );
    await rebuildStock(data.date, session);
  }
  if (data.received > 0)
    await make(
      BuyerPayment,
      {
        date: data.date,
        saleId: record._id,
        buyer: data.buyer,
        amountPaise: data.received,
        method: data.method,
        initial: true,
        actor,
      },
      session,
    );
  return showSale(record, data.received);
}
export async function buyerPays(body, { actor, session }) {
  const data = z
    .object({
      date: postingDate,
      saleId: objectId,
      amount: positiveMoney,
      method,
      notes: note,
    })
    .parse(body);
  const sale = await Sale.findById(data.saleId).session(session);
  if (!sale) throw problem(404, 'Sale was not found.');
  if (data.date < sale.date)
    throw problem(422, 'A receipt cannot predate its sale.');
  const payments = await BuyerPayment.find({ saleId: sale._id })
    .session(session)
    .lean();
  const received = payments.reduce((total, p) => total + p.amountPaise, 0);
  if (received + data.amount > sale.amountPaise)
    throw problem(409, 'Payment exceeds the buyer balance.');
  return showBuyerPayment(
    await make(
      BuyerPayment,
      {
        saleId: sale._id,
        date: data.date,
        buyer: sale.buyer,
        amountPaise: data.amount,
        method: data.method,
        notes: data.notes,
        initial: false,
        actor,
      },
      session,
    ),
  );
}
export async function wasteMilk(body, ctx) {
  const data = z
    .object({
      date: postingDate,
      shift,
      quantity: litres,
      reason,
      rejected: z.boolean().default(false),
      notes: note,
    })
    .parse(body);
  const row = await make(
    Waste,
    {
      date: data.date,
      ml: data.quantity,
      shift: data.shift,
      reason: data.reason,
      rejected: data.rejected,
      notes: data.notes,
      actor: ctx.actor,
    },
    ctx.session,
  );
  if (data.rejected) return showWaste(row);
  await move(
    row._id,
    {
      date: data.date,
      type: 'waste',
      direction: 'out',
      ml: data.quantity,
      reason: data.reason,
    },
    ctx,
  );
  await rebuildStock(data.date, ctx.session);
  return showWaste(
    row,
    (await Movement.findById(row._id).session(ctx.session)).cost,
  );
}
export async function dispatchMilk(body, ctx) {
  const data = z
    .object({
      date: postingDate,
      buyer: z.string().trim().min(1).max(120),
      quantity: litres,
      notes: note,
    })
    .parse(body);
  const row = await move(
    new mongoose.Types.ObjectId(),
    {
      date: data.date,
      type: 'dispatch',
      direction: 'out',
      ml: data.quantity,
      buyer: data.buyer,
      notes: data.notes,
    },
    ctx,
  );
  await rebuildStock(data.date, ctx.session);
  return showMove(await Movement.findById(row._id).session(ctx.session));
}
export async function adjustStock(body, ctx) {
  const data = z
    .object({
      date: postingDate,
      direction: z.enum(['in', 'out']),
      quantity: litres,
      rate: price.nullish(),
      reason,
    })
    .parse(body);
  if (data.direction === 'in' && data.rate == null)
    throw problem(422, 'Enter the stock value per litre for added milk.');
  const row = await move(
    new mongoose.Types.ObjectId(),
    {
      date: data.date,
      type: 'adjustment',
      direction: data.direction,
      ml: data.quantity,
      inputCost:
        data.direction === 'in'
          ? rounded(data.quantity, data.rate, 1000)
          : undefined,
      reason: data.reason,
    },
    ctx,
  );
  await rebuildStock(data.date, ctx.session);
  return showMove(await Movement.findById(row._id).session(ctx.session));
}
export const expenseCategories = [
  'Transportation',
  'Electricity',
  'Staff Salary',
  'Equipment',
  'Maintenance',
  'Packaging',
  'Other Expenses',
];
export async function addFinance(body, { session, actor }) {
  const data = z
    .object({
      date: postingDate,
      type: z.enum(['income', 'expense']),
      category: z.string(),
      amount: positiveMoney,
      method,
      description: z.string().trim().min(1).max(1000),
      attachment: z.string().max(700000).optional(),
    })
    .parse(body);
  const allowed = data.type === 'income' ? ['Other Income'] : expenseCategories;
  if (!allowed.includes(data.category))
    throw problem(
      422,
      'Choose a manual category. Milk purchases and sales are added automatically.',
    );
  if (
    data.attachment &&
    !/^data:(application\/pdf|image\/(png|jpeg));base64,[A-Za-z0-9+/]+=*$/.test(
      data.attachment,
    )
  )
    throw problem(422, 'Use a small PDF, PNG or JPEG receipt.');
  return showFinance(
    await make(
      Finance,
      {
        date: data.date,
        type: data.type,
        category: data.category,
        amountPaise: data.amount,
        method: data.method,
        description: data.description,
        attachment: data.attachment,
        actor,
      },
      session,
    ),
  );
}
