import { createHash } from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import { Member, getSettings, audit, transaction } from "../core/models.js";
import { Lock, Command, Rate, Collection, Movement } from "./models.js";
import {
  objectId,
  postingDate,
  validDate,
  shift,
  litres,
  percent,
  price,
  note,
  reason,
  inventoryBalance,
  rounded,
  problem,
} from "./math.js";
import { showCollection, showRate } from "./format.js";
import { openPeriod, verifyFarmerBalance } from "./statements.js";

export const make = async (Model, body, session) =>
  (await Model.create([body], { session }))[0];
export async function mutate(
  req,
  operation,
  action,
  { freeze = false, requiredKey = false } = {},
) {
  const actor = req.user.id;
  const key = req.get("Idempotency-Key");
  const needsKey =
    requiredKey ||
    (operation === "/collections" && req.body?.additional === true);
  if ((needsKey && !key) || (key && !/^[A-Za-z0-9._:-]{8,120}$/.test(key)))
    throw problem(
      422,
      "A valid request reference is required. Refresh and try again.",
    );
  const payload = JSON.stringify([operation, req.body], (_field, value) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, value[key]]),
      );
    }
    return value;
  });
  const digest = createHash("sha256").update(payload).digest("hex");
  return transaction(async (session) => {
    const update = {
      $inc: { sequence: 1 },
      ...(freeze ? { $set: { cycleFrozen: true } } : {}),
    };
    const lock = await Lock.findOneAndUpdate({ _id: "ledger" }, update, {
      upsert: true,
      new: true,
      session,
    });
    if (key) {
      const prior = await Command.findOne({ actor, key }).session(session);
      if (prior) {
        const originalDigest = createHash("sha256")
          .update(JSON.stringify([operation, req.body]))
          .digest("hex");
        if (prior.digest !== digest && prior.digest !== originalDigest)
          throw problem(
            409,
            "This request reference was already used for a different entry.",
          );
        return prior.result;
      }
    }
    const result = await action({
      actor,
      session,
      sequence: lock.sequence,
      user: req.user,
    });
    if (key)
      await make(Command, { actor, key, digest, operation, result }, session);
    await audit(
      req.user,
      operation,
      "Dairy ledger",
      result.id || operation,
      result.reason || result.modificationReason || "",
      session,
    );
    return result;
  });
}

const band = z.object({
  minFat: percent,
  maxFat: percent,
  minSnf: percent.optional(),
  maxSnf: percent.optional(),
  rate: price,
});
const rateBody = z.object({
  effectiveDate: validDate,
  method: z.enum(["fixed", "fat", "fat-snf"]),
  purchaseRate: price.nullish(),
  sellingRate: price,
  bands: z.array(band).max(250).default([]),
});
export async function createRate(body, { session, actor }) {
  const data = rateBody.parse(body);
  if (data.method === "fixed" && data.purchaseRate == null)
    throw problem(422, "Enter the fixed purchase rate.");
  if (data.method !== "fixed" && !data.bands.length)
    throw problem(422, "Add at least one pricing band.");
  const bands = [];
  for (const item of data.method === "fixed" ? [] : data.bands) {
    if (
      data.method === "fat-snf" &&
      (item.minSnf == null || item.maxSnf == null)
    )
      throw problem(422, "Enter SNF limits for each band.");
    const minSnf = data.method === "fat" ? 0 : item.minSnf;
    const maxSnf = data.method === "fat" ? 10000 : item.maxSnf;
    if (item.minFat > item.maxFat || minSnf > maxSnf)
      throw problem(422, "Check the minimum and maximum values for each band.");
    if (
      bands.some(
        (b) =>
          b.minFat <= item.maxFat &&
          b.maxFat >= item.minFat &&
          b.minSnf <= maxSnf &&
          b.maxSnf >= minSnf,
      )
    )
      throw problem(
        422,
        "Pricing bands overlap. Each measurement must match only one band.",
      );
    bands.push({
      minFat: item.minFat,
      maxFat: item.maxFat,
      minSnf,
      maxSnf,
      paise: item.rate,
    });
  }
  if (data.method === "fat-snf" && !(await getSettings(session)).enableSnf)
    throw problem(422, "Enable SNF in Settings first.");
  if (await Rate.exists({ effectiveDate: data.effectiveDate }).session(session))
    throw problem(409, "A rate already starts on that date.");
  return showRate(
    await make(
      Rate,
      {
        effectiveDate: data.effectiveDate,
        method: data.method,
        purchasePaise: data.method === "fixed" ? data.purchaseRate : null,
        sellingPaise: data.sellingRate,
        bands,
        actor,
      },
      session,
    ),
  );
}
export function effectiveRate(date, session = null) {
  return Rate.findOne({ effectiveDate: { $lte: date } })
    .sort({ effectiveDate: -1 })
    .session(session);
}
export const collectionBody = z.object({
  memberId: objectId,
  date: postingDate,
  shift,
  quantity: litres,
  fat: percent,
  snf: percent.nullish(),
  milkType: z.string().trim().max(80).optional(),
  notes: note,
  additional: z.boolean().optional(),
  reason: reason.optional(),
  expectedRuleId: objectId.optional(),
});
async function quoteData(data, session, existing) {
  const previous = existing?.date === data.date ? existing : null;
  const measuredSnf = data.snf === undefined ? previous?.snf100 : data.snf;
  const milkType = data.milkType ?? previous?.milkType ?? "";
  const settings = await getSettings(session);
  const member = await Member.findById(data.memberId).session(session);
  if (!member) throw problem(404, "Member was not found.");
  if (member.suspended && String(previous?.memberId) !== data.memberId)
    throw problem(409, "This member is suspended.");
  if (data.date < member.joinedOn)
    throw problem(422, "Collection date is before the member joined.");
  if (milkType && !settings.enableMilkType && milkType !== previous?.milkType)
    throw problem(422, "Milk type is disabled in Settings.");
  if (
    measuredSnf != null &&
    !settings.enableSnf &&
    measuredSnf !== previous?.snf100
  )
    throw problem(422, "SNF is disabled in Settings.");
  const rule = previous
    ? await Rate.findById(previous.ruleId).session(session)
    : await effectiveRate(data.date, session);
  if (!rule) throw problem(422, "Configure a milk rate for this date first.");
  let appliedPaise = rule.purchasePaise;
  if (rule.method !== "fixed") {
    if (rule.method === "fat-snf" && measuredSnf == null)
      throw problem(422, "Enter SNF for this pricing rule.");
    const match = rule.bands.find(
      (b) =>
        b.minFat <= data.fat &&
        b.maxFat >= data.fat &&
        (rule.method === "fat" ||
          (b.minSnf <= measuredSnf && b.maxSnf >= measuredSnf)),
    );
    if (!match)
      throw problem(422, "No pricing band covers these measurements.");
    appliedPaise = match.paise;
  }
  return {
    date: data.date,
    memberId: member._id,
    memberName: member.name,
    memberCode: member.memberCode,
    shift: data.shift,
    ml: data.quantity,
    fat100: data.fat,
    snf100: measuredSnf ?? null,
    milkType,
    notes: data.notes,
    appliedPaise,
    amountPaise: rounded(data.quantity, appliedPaise, 1000),
    pricingMethod: rule.method,
    ruleId: rule._id,
  };
}
export async function quote(body, session = null) {
  const data = collectionBody.parse(body);
  let existing;
  if (body.recordId) {
    existing = await Collection.findById(objectId.parse(body.recordId))
      .select("date ruleId memberId snf100 milkType")
      .session(session);
    if (!existing) throw problem(404, "Collection was not found.");
  }
  const record = await quoteData(data, session, existing);
  return {
    rate: record.appliedPaise / 100,
    amount: record.amountPaise / 100,
    quantity: record.ml / 1000,
    ruleId: record.ruleId,
    pricingMethod: record.pricingMethod,
  };
}

export async function rebuildStock(date, session) {
  const prior = await Movement.findOne({ date: { $lt: date } })
    .sort({ date: -1, sequence: -1, _id: -1 })
    .session(session)
    .lean();
  const entries = await Movement.find({ date: { $gte: date } })
    .sort({ date: 1, sequence: 1, _id: 1 })
    .session(session)
    .lean();
  const opening = prior
    ? [{ direction: "in", ml: prior.balanceMl, inputCost: prior.balanceValue }]
    : [];
  const valued = inventoryBalance([...opening, ...entries]).slice(
    opening.length,
  );
  const updates = valued
    .filter(
      (x) =>
        x.row.cost !== x.cost ||
        x.row.balanceMl !== x.balanceMl ||
        x.row.balanceValue !== x.balanceValue,
    )
    .map(({ row, cost, balanceMl, balanceValue }) => ({
      updateOne: {
        filter: { _id: row._id },
        update: { $set: { cost, balanceMl, balanceValue } },
      },
    }));
  if (updates.length) await Movement.bulkWrite(updates, { session });
}
export async function move(sourceId, data, { session, actor, sequence }) {
  return make(
    Movement,
    { _id: sourceId, sourceId, ...data, actor, sequence },
    session,
  );
}
export async function saveCollection(
  body,
  ctx,
  id = null,
  { rebuild = true } = {},
) {
  const { actor, session, user } = ctx;
  const data = collectionBody.parse(body);
  if (data.additional && (user.role !== "admin" || !data.reason))
    throw problem(
      403,
      "An admin must authorize an extra delivery and give a reason.",
    );
  const old = id
    ? await Collection.findById(objectId.parse(id)).session(session)
    : null;
  if (id && !old) throw problem(404, "Collection was not found.");
  if (old && !data.reason)
    throw problem(422, "Give a reason for the correction.");
  await openPeriod(data.memberId, data.date, session);
  if (old) await openPeriod(old.memberId, old.date, session);
  const fields = await quoteData(data, session, old);
  if (data.expectedRuleId && data.expectedRuleId !== String(fields.ruleId)) {
    throw problem(
      409,
      "The milk rate changed. Check the updated amount before saving.",
    );
  }
  const key = { memberId: data.memberId, date: data.date, shift: data.shift };
  let delivery = old?.delivery ?? 1;
  if (data.additional && !old) {
    const last = await Collection.findOne(key)
      .sort({ delivery: -1 })
      .session(session);
    delivery = (last?.delivery || 0) + 1;
  }
  if (
    await Collection.exists({
      ...key,
      delivery,
      ...(old ? { _id: { $ne: old._id } } : {}),
    }).session(session)
  )
    throw problem(
      409,
      "A collection already exists for this member, date and shift.",
    );
  const changeDate = old && old.date < data.date ? old.date : data.date;
  if (old)
    await audit(
      user,
      "Collection before correction",
      "Milk collection",
      old.id,
      JSON.stringify(showCollection(old)),
      session,
    );
  const oldMemberId = old?.memberId;
  const record = old
    ? await Collection.findByIdAndUpdate(
        old._id,
        {
          $set: {
            ...fields,
            delivery,
            modifiedBy: actor,
            modificationReason: data.reason,
          },
        },
        { new: true, session },
      )
    : await make(
        Collection,
        { ...fields, actor, delivery, modificationReason: data.reason },
        session,
      );
  const movement = {
    date: data.date,
    type: "collection",
    direction: "in",
    ml: fields.ml,
    inputCost: fields.amountPaise,
  };
  if (old)
    await Movement.updateOne(
      { sourceId: record._id },
      { $set: movement },
      { session },
    );
  else await move(record._id, movement, ctx);
  if (rebuild) await rebuildStock(changeDate, session);
  for (const memberId of new Set([
    String(record.memberId),
    ...(oldMemberId ? [String(oldMemberId)] : []),
  ])) {
    const last = await Collection.findOne({ memberId })
      .sort({ date: -1 })
      .session(session);
    await Member.updateOne(
      { _id: memberId },
      { $set: { lastMilkDate: last?.date || null } },
      { session },
    );
    if (old) await verifyFarmerBalance(memberId, session);
  }
  return showCollection(record);
}
export async function importRows(body, ctx, commit) {
  const rows = z
    .array(
      z.object({ memberCode: z.string().trim().min(1).max(30) }).passthrough(),
    )
    .min(1)
    .max(250)
    .parse(body.rows);
  const seen = new Set(),
    preview = [],
    ready = [];
  const { session } = ctx;
  for (const [index, raw] of rows.entries()) {
    try {
      const member = await Member.findOne({
        memberCode: raw.memberCode,
      }).session(session);
      if (!member) throw problem(422, "Unknown member code.");
      const input = {
        memberId: String(member._id),
        date: raw.date,
        shift: raw.shift,
        quantity: raw.quantity,
        fat: raw.fat,
        ...(raw.snf !== "" && raw.snf != null ? { snf: raw.snf } : {}),
        milkType: raw.milkType || "",
        notes: raw.notes || "",
        expectedRuleId: raw.expectedRuleId,
      };
      const key = [input.memberId, input.date, input.shift].join("/");
      const priced = await quote(input, session);
      await openPeriod(member._id, input.date, session);
      if (
        seen.has(key) ||
        (await Collection.exists({
          memberId: member._id,
          date: input.date,
          shift: input.shift,
        }).session(session))
      )
        throw problem(409, "Duplicate collection.");
      seen.add(key);
      ready.push(input);
      preview.push({
        row: index + 1,
        valid: true,
        amount: priced.amount,
        ruleId: priced.ruleId,
      });
    } catch (err) {
      if (!(err instanceof z.ZodError) && !err.status) throw err;
      preview.push({
        row: index + 1,
        valid: false,
        error: err.issues?.[0]?.message || err.message,
      });
    }
  }
  const valid = ready.length === rows.length;
  if (commit && !valid)
    throw problem(422, "Import validation failed. Preview the file again.");
  if (commit) {
    for (const item of ready)
      await saveCollection(item, ctx, null, { rebuild: false });
    await rebuildStock(ready.map((x) => x.date).sort()[0], session);
  }
  return { rows: preview, valid, count: ready.length };
}
