import { Router } from 'express';
import { z } from 'zod';
import { transaction } from '../core/models.js';
import {
  Rate,
  Collection,
  Sale,
  Payment,
  Correction,
  Movement,
  BuyerPayment,
  Waste,
} from './models.js';
import { validDate, objectId, shift, problem } from './math.js';
import {
  showRate,
  showCollection,
  showSale,
  showPayment,
  showCorrection,
  showMove,
  showBuyerPayment,
  showWaste,
} from './format.js';
import {
  mutate,
  createRate,
  quote,
  saveCollection,
  importRows,
} from './ledger.js';
import { statements } from './statements.js';
import {
  payFarmer,
  correctFarmer,
  closeCycle,
  sell,
  buyerPays,
  wasteMilk,
  dispatchMilk,
  adjustStock,
  addFinance,
} from './operations.js';
import { summary, financeRows } from './reports.js';

const router = Router();
const allowed = {
  all: (u) => ['admin', 'staff', 'member'].includes(u.role),
  admin: (u) => u.role === 'admin',
  ops: (u) => u.role === 'admin' || u.role === 'staff',
  farmer: (u) => u.role === 'admin' || u.role === 'member',
  sale: (u) => u.role === 'admin' || (u.role === 'staff' && u.canSell),
  waste: (u) => u.role === 'admin' || (u.role === 'staff' && u.canWaste),
  stock: (u) =>
    u.role === 'admin' || (u.role === 'staff' && (u.canWaste || u.canSell)),
};
function handler(permission, action, status = 200) {
  return async (req, res, next) => {
    try {
      if (!req.user || !allowed[permission](req.user))
        throw problem(403, 'You do not have access to this page.');
      const result = await action(req);
      res.status(status).json(result);
    } catch (error) {
      if (error instanceof z.ZodError)
        return next(
          problem(
            422,
            error.issues
              .map((e) => e.path.join('.') + ' ' + e.message)
              .join('. '),
          ),
        );
      if (error.code === 11000)
        return next(problem(409, 'This entry already exists.'));
      next(error);
    }
  };
}
const filterSchema = z.object({
  from: validDate.optional(),
  to: validDate.optional(),
  memberId: objectId.optional(),
  shift: shift.optional(),
});
function filters(req) {
  const q = filterSchema.parse(req.query);
  if (q.from && q.to && q.from > q.to)
    throw problem(422, 'The start date must be on or before the end date.');
  if (req.user.role === 'member') {
    const id = String(req.user.memberId || '');
    if (!objectId.safeParse(id).success || (q.memberId && q.memberId !== id))
      throw problem(403, 'Only your own records are available.');
    q.memberId = id;
  }
  return q;
}
function query(req, { member = false, shifts = false } = {}) {
  const q = filters(req),
    dates = {};
  if (q.from) dates.$gte = q.from;
  if (q.to) dates.$lte = q.to;
  return {
    ...(Object.keys(dates).length ? { date: dates } : {}),
    ...(member && q.memberId ? { memberId: q.memberId } : {}),
    ...(shifts && q.shift ? { shift: q.shift } : {}),
  };
}
function post(route, permission, fn, options) {
  router.post(
    route,
    handler(
      permission,
      (req) => mutate(req, route, (ctx) => fn(req.body, ctx), options),
      201,
    ),
  );
}
function listing(route, role, Model, format, options) {
  router.get(
    route,
    handler(role, async (req) =>
      (
        await Model.find(query(req, options))
          .sort({ date: -1, createdAt: -1 })
          .lean()
      ).map((r) => format(r)),
    ),
  );
}
router.get(
  '/summary',
  handler('all', (req) =>
    transaction((session) => summary(filters(req), req.user, session)),
  ),
);
router.get(
  '/rates',
  handler('ops', async () =>
    (await Rate.find().sort({ effectiveDate: -1 }).lean()).map(showRate),
  ),
);
post('/rates', 'admin', createRate);
listing('/collections', 'all', Collection, showCollection, {
  member: true,
  shifts: true,
});
router.post(
  '/collections/quote',
  handler('ops', (req) => quote(req.body)),
);
router.post(
  '/collections/import/preview',
  handler('admin', (req) => importRows(req.body, { session: null }, false)),
);
post(
  '/collections/import',
  'admin',
  (body, ctx) => importRows(body, ctx, true),
  { freeze: true, requiredKey: true },
);
post('/collections', 'ops', saveCollection, { freeze: true });
router.patch(
  '/collections/:id',
  handler('admin', (req) =>
    mutate(
      req,
      'correct-collection/' + req.params.id,
      (ctx) => saveCollection(req.body, ctx, req.params.id),
      { freeze: true },
    ),
  ),
);
listing('/payments', 'farmer', Payment, showPayment, { member: true });
post('/payments', 'admin', payFarmer, { freeze: true, requiredKey: true });
listing('/deductions', 'farmer', Correction, showCorrection, { member: true });
post('/deductions', 'admin', correctFarmer, {
  freeze: true,
  requiredKey: true,
});
router.get(
  '/statements',
  handler('farmer', (req) =>
    transaction((session) => statements(filters(req), session)),
  ),
);
post('/statements/close', 'admin', closeCycle, { freeze: true });
router.get(
  '/stock',
  handler('stock', async (req) => {
    const moves = await Movement.find(query(req))
      .sort({ date: -1, sequence: -1, _id: -1 })
      .lean();
    return moves.map((r) => showMove(r));
  }),
);
post('/adjustments', 'admin', adjustStock, { requiredKey: true });
post('/dispatches', 'sale', dispatchMilk, { requiredKey: true });
router.get(
  '/sales',
  handler('sale', async (req) => {
    const { to } = filters(req);
    const rows = await Sale.find(query(req))
      .sort({ date: -1, createdAt: -1 })
      .lean();
    const receipts = await BuyerPayment.aggregate([
      {
        $match: {
          saleId: { $in: rows.map((x) => x._id) },
          ...(to ? { date: { $lte: to } } : {}),
        },
      },
      { $group: { _id: '$saleId', total: { $sum: '$amountPaise' } } },
    ]);
    const bySale = new Map(receipts.map((x) => [String(x._id), x.total]));
    return rows.map((row) => showSale(row, bySale.get(String(row._id)) || 0));
  }),
);
post('/sales', 'sale', sell, { requiredKey: true });
listing('/buyer-payments', 'sale', BuyerPayment, showBuyerPayment);
post('/buyer-payments', 'sale', buyerPays, { requiredKey: true });
router.get(
  '/waste',
  handler('waste', async (req) => {
    const rows = await Waste.find(query(req, { shifts: true }))
      .sort({ date: -1, createdAt: -1 })
      .lean();
    const costs = await Movement.find({
      sourceId: { $in: rows.map((r) => r._id) },
    })
      .select('sourceId cost')
      .lean();
    const byId = new Map(costs.map((r) => [String(r.sourceId), r.cost]));
    return rows.map((r) => showWaste(r, byId.get(String(r._id)) || 0));
  }),
);
post('/waste', 'waste', wasteMilk, { requiredKey: true });
router.get(
  '/finance',
  handler('admin', (req) => financeRows(query(req))),
);
post('/finance', 'admin', addFinance, { requiredKey: true });
export default router;
