import mongoose from 'mongoose';

const { Schema } = mongoose;
const ref = Schema.Types.ObjectId;
function model(name, definition, indexes = [], collection) {
  const schema = new Schema(definition, { timestamps: true, collection });
  for (const [fields, options] of indexes) schema.index(fields, options);
  return mongoose.models[name] || mongoose.model(name, schema);
}
const posted = {
  date: { type: String, required: true, index: true },
  actor: { type: ref, required: true },
  notes: String,
};
const indexedRef = { type: ref, required: true, index: true };
export const Lock = model(
  'DairyLedgerLock',
  { _id: String, sequence: Number, cycleFrozen: Boolean },
  [],
  'dairy_ledger_locks',
);
export const Command = model(
  'LedgerCommand',
  {
    actor: ref,
    key: String,
    operation: String,
    digest: String,
    result: Schema.Types.Mixed,
  },
  [[{ actor: 1, key: 1 }, { unique: true }]],
);
export const Rate = model(
  'MilkRate',
  {
    effectiveDate: String,
    method: String,
    purchasePaise: Number,
    sellingPaise: Number,
    bands: [
      {
        _id: false,
        minFat: Number,
        maxFat: Number,
        minSnf: Number,
        maxSnf: Number,
        paise: Number,
      },
    ],
    actor: ref,
  },
  [[{ effectiveDate: 1 }, { unique: true }]],
);
export const Collection = model(
  'MilkCollection',
  {
    ...posted,
    memberId: indexedRef,
    memberName: String,
    memberCode: String,
    shift: String,
    delivery: Number,
    ml: Number,
    fat100: Number,
    snf100: Number,
    milkType: String,
    appliedPaise: Number,
    amountPaise: Number,
    ruleId: ref,
    pricingMethod: String,
    modifiedBy: ref,
    modificationReason: String,
  },
  [[{ memberId: 1, date: 1, shift: 1, delivery: 1 }, { unique: true }]],
);
export const Payment = model('FarmerPayment', {
  ...posted,
  memberId: indexedRef,
  memberName: String,
  memberCode: String,
  amountPaise: Number,
  method: String,
  start: String,
  end: String,
  payablePaise: Number,
  duePaise: Number,
  cycleMl: Number,
});
export const Correction = model('FarmerStatementAdjustment', {
  ...posted,
  memberId: indexedRef,
  memberName: String,
  memberCode: String,
  amountPaise: Number,
  direction: String,
  reason: String,
});
export const Closed = model(
  'ClosedPaymentCycle',
  {
    memberId: indexedRef,
    start: String,
    end: String,
    snapshot: Schema.Types.Mixed,
    actor: ref,
  },
  [[{ memberId: 1, start: 1 }, { unique: true }]],
);
export const Sale = model(
  'MilkSale',
  {
    ...posted,
    buyer: String,
    ml: Number,
    appliedPaise: Number,
    amountPaise: Number,
    initialPaise: Number,
    method: String,
    dispatchId: ref,
  },
  [
    [
      { dispatchId: 1 },
      {
        unique: true,
        partialFilterExpression: { dispatchId: { $type: 'objectId' } },
      },
    ],
  ],
);
export const BuyerPayment = model('BuyerPayment', {
  ...posted,
  saleId: indexedRef,
  buyer: String,
  amountPaise: Number,
  method: String,
  initial: Boolean,
});
export const Waste = model('MilkWastage', {
  ...posted,
  shift: String,
  ml: Number,
  reason: String,
  rejected: Boolean,
});
export const Movement = model(
  'MilkStockMovement',
  {
    ...posted,
    sequence: Number,
    sourceId: ref,
    type: String,
    direction: String,
    ml: Number,
    inputCost: Number,
    cost: Number,
    balanceMl: Number,
    balanceValue: Number,
    buyer: String,
    reason: String,
    linkedSaleId: ref,
  },
  [
    [{ sourceId: 1 }, { unique: true }],
    [{ date: 1, sequence: 1 }, {}],
  ],
);
export const Finance = model('DairyCashEntry', {
  ...posted,
  type: String,
  category: String,
  amountPaise: Number,
  method: String,
  description: String,
  attachment: String,
});
