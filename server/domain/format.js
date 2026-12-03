const base = (r) => ({
  id: String(r._id),
  _id: String(r._id),
  date: r.date,
  createdBy: r.actor,
  createdAt: r.createdAt,
  notes: r.notes || '',
});
const owner = (r) => ({
  memberId: String(r.memberId),
  memberName: r.memberName,
  memberCode: r.memberCode,
});
export const showRate = (r) => ({
  ...base(r),
  date: r.effectiveDate,
  effectiveDate: r.effectiveDate,
  method: r.method,
  purchaseRate: r.purchasePaise == null ? null : r.purchasePaise / 100,
  sellingRate: r.sellingPaise / 100,
  bands: r.bands.map((b) => ({
    minFat: b.minFat / 100,
    maxFat: b.maxFat / 100,
    minSnf: b.minSnf / 100,
    maxSnf: b.maxSnf / 100,
    rate: b.paise / 100,
  })),
});
export const showCollection = (r) => ({
  ...base(r),
  ...owner(r),
  shift: r.shift,
  quantity: r.ml / 1000,
  fat: r.fat100 / 100,
  snf: r.snf100 == null ? null : r.snf100 / 100,
  milkType: r.milkType,
  rate: r.appliedPaise / 100,
  amount: r.amountPaise / 100,
  ruleId: r.ruleId,
  pricingMethod: r.pricingMethod,
  delivery: r.delivery,
  modifiedBy: r.modifiedBy,
  modificationReason: r.modificationReason,
});
export const showPayment = (r) => ({
  ...base(r),
  ...owner(r),
  reference: 'P-' + String(r._id).toUpperCase(),
  amount: r.amountPaise / 100,
  method: r.method,
  start: r.start,
  end: r.end,
  payable: r.payablePaise / 100,
  due: r.duePaise / 100,
  quantity: r.cycleMl / 1000,
});
export const showCorrection = (r) => ({
  ...base(r),
  ...owner(r),
  direction: r.direction,
  amount: r.amountPaise / 100,
  reason: r.reason,
});
export const showMove = (r) => ({
  ...base(r),
  sourceId: String(r.sourceId),
  type: r.type,
  direction: r.direction,
  quantity: r.ml / 1000,
  amount: r.cost / 100,
  balance: r.balanceMl / 1000,
  stockValue: r.balanceValue / 100,
  buyer: r.buyer,
  linkedSaleId: r.linkedSaleId,
  reason: r.reason,
});
export const showWaste = (r, cost = 0) => ({
  ...base(r),
  shift: r.shift,
  quantity: r.ml / 1000,
  reason: r.reason,
  rejected: r.rejected,
  amount: cost / 100,
  loss: cost / 100,
});
export const showSale = (r, received) => ({
  ...base(r),
  buyer: r.buyer,
  quantity: r.ml / 1000,
  rate: r.appliedPaise / 100,
  amount: r.amountPaise / 100,
  received: received / 100,
  due: (r.amountPaise - received) / 100,
  method: r.method,
  dispatchId: r.dispatchId,
});
export const showBuyerPayment = (r) => ({
  ...base(r),
  saleId: String(r.saleId),
  buyer: r.buyer,
  amount: r.amountPaise / 100,
  method: r.method,
  initial: r.initial,
});
export const showFinance = (r) => ({
  ...base(r),
  type: r.type,
  category: r.category,
  amount: r.amountPaise / 100,
  method: r.method,
  description: r.description,
  attachment: r.attachment || '',
  derived: false,
});
