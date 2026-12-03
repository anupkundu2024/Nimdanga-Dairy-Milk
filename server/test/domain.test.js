import { randomUUID } from "node:crypto";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import request from "supertest";
import app from "../app.js";
import { AuditLog, Member, Settings } from "../core/models.js";
import * as ledgerModels from "../domain/models.js";
import { cycle, dayPlus, today } from "../domain/math.js";
import { startTestDb, stopTestDb, createTestAdmin } from "./harness.js";

const first = "2025-03-01";
const next = "2025-03-11";
const password = "Example-test-password-793";
let owner, clerk, farmer, member, other, adminCredentials;
async function account(credentials) {
  const client = request.agent(app);
  const { body } = await client
    .post("/api/auth/login")
    .send(credentials)
    .expect(200);
  return { client, token: body.csrfToken };
}
function write(
  path,
  body,
  { actor = owner, method = "post", key = randomUUID() } = {},
) {
  const req = actor.client[method]("/api" + path).set(
    "X-CSRF-Token",
    actor.token,
  );
  if (key) req.set("Idempotency-Key", key);
  return req.send(body);
}
function get(path, query = {}, actor = owner) {
  return actor.client.get("/api" + path).query(query);
}
function rate(purchaseRate = 40, effectiveDate = first) {
  return write("/rates", {
    effectiveDate,
    method: "fixed",
    purchaseRate,
    sellingRate: 60,
  }).expect(201);
}
function milk(fields = {}, options = {}) {
  return write(
    "/collections",
    {
      memberId: member._id,
      date: first,
      shift: "morning",
      quantity: 10,
      fat: 4.25,
      ...fields,
    },
    options,
  );
}
function pay(amount, date = first, options = {}) {
  return write(
    "/payments",
    { memberId: member._id, date, method: "UPI", amount },
    options,
  );
}

describe("Dairy ledger integration", () => {
  beforeAll(async () => {
    await startTestDb();
    adminCredentials = await createTestAdmin();
    owner = await account(adminCredentials);
    member = (
      await write("/members", {
        name: "Test supplier one",
        mobile: "9000000901",
        joinedOn: "2024-01-01",
        password,
      }).expect(201)
    ).body;
    other = (
      await write("/members", {
        name: "Test supplier two",
        mobile: "9000000902",
        joinedOn: "2024-01-01",
      }).expect(201)
    ).body;
    farmer = await account({ login: member.memberCode, password });
    await write("/staff", {
      name: "Test collector",
      login: "test-collector",
      password,
    }).expect(201);
    clerk = await account({ login: "test-collector", password });
  });
  beforeEach(async () => {
    // This harness connects only to a fresh, disposable replica set database.
    await Promise.all(
      Object.values(ledgerModels).map((model) => model.deleteMany({})),
    );
    await Member.updateMany(
      {},
      { $set: { lastMilkDate: null, suspended: false } },
    );
    await Settings.findByIdAndUpdate(
      "society",
      {
        cycleStart: first,
        cycleDays: 10,
        cycleSchedule: [],
        enableSnf: false,
        enableMilkType: false,
      },
      { upsert: true },
    );
  });
  afterAll(stopTestDb);

  it("changes cycle length prospectively while preserving closed statements, receipt dates, and carried balances", async () => {
    await rate();
    await milk().expect(201);
    const receipt = (await pay(100, first).expect(201)).body;
    const snapshot = (
      await write("/statements/close", {
        memberId: member._id,
        date: first,
      }).expect(201)
    ).body;
    const options = (await get("/settings").expect(200)).body;
    const boundary = options.cycleEditStart;
    expect(options).toMatchObject({ cycleInUse: true, activeCycleDays: 10 });
    const change = (date, days) =>
      write(
        "/settings",
        { cycleStart: date, cycleDays: days },
        { method: "patch" },
      );
    await change(dayPlus(boundary, 1), 7).expect(409);
    await change(first, 7).expect(409);
    await change(boundary, 5).expect(200);
    const updated = (await change(boundary, 7).expect(200)).body;
    expect(updated.cycleSchedule).toEqual([
      { cycleStart: boundary, cycleDays: 7 },
    ]);
    expect(updated.cycleDays).toBe(10);
    expect(
      (
        await get("/statements", {
          memberId: member._id,
          from: first,
          to: snapshot.end,
        }).expect(200)
      ).body,
    ).toEqual([snapshot]);
    const secondChange = dayPlus(boundary, 14);
    await change(secondChange, 3).expect(200);
    const projected = (
      await get("/statements", {
        memberId: member._id,
        from: boundary,
        to: secondChange,
      }).expect(200)
    ).body;
    expect(projected.map((r) => [r.start, r.end, r.previousDue])).toEqual([
      [secondChange, dayPlus(secondChange, 2), 300],
      [dayPlus(boundary, 7), dayPlus(boundary, 13), 300],
      [boundary, dayPlus(boundary, 6), 300],
    ]);
    const clock = vi
      .spyOn(Date, "now")
      .mockReturnValue(Date.parse(boundary + "T06:00:00Z"));
    try {
      const laterOwner = await account(adminCredentials);
      const afterChange = (
        await pay(125, boundary, { actor: laterOwner }).expect(201)
      ).body;
      expect(afterChange).toMatchObject({
        start: boundary,
        end: dayPlus(boundary, 6),
        payable: 300,
        due: 175,
      });
      const history = (await get("/payments", {}, laterOwner).expect(200)).body;
      expect(history.find((r) => r.id === receipt.id)).toEqual(receipt);
      const current = (await get("/settings", {}, laterOwner).expect(200)).body;
      expect(current.activeCycleDays).toBe(7);
    } finally {
      clock.mockRestore();
    }
  });

  it("quotes configured rates, rounds paise, preserves historical rules on edits, and checks stale quotes", async () => {
    const delivery = {
      memberId: member._id,
      shift: "morning",
      date: "2025-03-04",
      quantity: "1.235",
      fat: "4.05",
    };
    await write("/collections/quote", delivery).expect(422);
    const oldRule = (await rate(45.55)).body;
    expect(
      (await write("/collections/quote", delivery).expect(200)).body,
    ).toMatchObject({ rate: 45.55, amount: 56.25 });
    const original = (await milk(delivery).expect(201)).body;
    await rate(65, "2025-03-03");
    expect(
      (
        await write("/collections/quote", {
          ...delivery,
          recordId: original.id,
        }).expect(200)
      ).body,
    ).toMatchObject({ rate: 45.55 });
    await milk({
      ...delivery,
      shift: "evening",
      expectedRuleId: oldRule.id,
    }).expect(409);
    await write(
      "/collections/" + original.id,
      {
        ...delivery,
        quantity: 2,
        reason: "Rechecked the scale",
        expectedRuleId: oldRule.id,
      },
      { method: "patch" },
    ).expect(200);
    const [saved] = (await get("/collections").expect(200)).body;
    expect(saved).toMatchObject({
      amount: 91.1,
      rate: 45.55,
      ruleId: oldRule.id,
      quantity: 2,
      modificationReason: "Rechecked the scale",
    });
    expect(
      await AuditLog.exists({
        entityId: original.id,
        action: "Collection before correction",
      }),
    ).toBeTruthy();
    await milk({ ...delivery, quantity: "0.0001" }).expect(422);
    await milk({ ...delivery, fat: 101 }).expect(422);
    await milk({ ...delivery, date: "2025-02-30" }).expect(422);
  });

  it("uses inclusive FAT/SNF bands, rejects overlapping bands and missing measurements", async () => {
    const bands = [
      { minFat: 3, maxFat: 4, minSnf: 8, maxSnf: 9, rate: 46.25 },
      { minFat: 4.01, maxFat: 5, minSnf: 8, maxSnf: 9, rate: 49 },
    ];
    const rule = {
      effectiveDate: first,
      method: "fat-snf",
      sellingRate: 60,
      bands,
    };
    await write("/rates", rule).expect(422);
    await write(
      "/settings",
      { enableSnf: true, enableMilkType: true },
      { method: "patch" },
    ).expect(200);
    await write("/rates", { ...rule, bands: [bands[0], bands[0]] }).expect(422);
    await write("/rates", rule).expect(201);
    await milk({ fat: 4 }).expect(422);
    await milk({ fat: 4, snf: 7.99 }).expect(422);
    expect(
      (await milk({ fat: 4, snf: 9, milkType: "Cow" }).expect(201)).body,
    ).toMatchObject({ rate: 46.25, amount: 462.5, snf: 9, milkType: "Cow" });
    await write("/rates", {
      effectiveDate: next,
      method: "fat",
      sellingRate: 61,
      bands: [{ minFat: 3.5, maxFat: 5, rate: 48 }],
    }).expect(201);
    expect((await milk({ date: next, fat: 4 }).expect(201)).body.rate).toBe(48);
  });

  it("allows each shift once, authorizes extra deliveries and preserves balances for inactive or suspended members", async () => {
    await rate();
    expect((await get("/members/" + member._id).expect(200)).body.status).toBe(
      "Inactive",
    );
    const entry = (await milk({ date: today() }, { actor: clerk }).expect(201))
      .body;
    expect((await get("/members/" + member._id).expect(200)).body.status).toBe(
      "Active",
    );
    await milk({ date: today() }).expect(409);
    await milk({ date: today(), shift: "evening" }).expect(201);
    await milk(
      { date: today(), additional: true, reason: "Second delivery" },
      { actor: clerk },
    ).expect(403);
    await milk({
      date: today(),
      additional: true,
      reason: "Second delivery",
    }).expect(201);
    await write(
      "/collections/" + entry.id,
      {},
      { actor: clerk, method: "patch" },
    ).expect(403);
    await write(
      "/members/" + member._id,
      { suspended: true },
      { method: "patch" },
    ).expect(200);
    await milk({
      date: today(),
      additional: true,
      reason: "Third delivery",
    }).expect(409);
    expect(
      (await get("/summary", { memberId: member._id }).expect(200)).body,
    ).toMatchObject({ quantity: 30, due: 1200 });
  });

  it("carries a partial balance across a quiet ten-day period, freezes statements and posts dated corrections", async () => {
    await rate();
    await milk().expect(201);
    await milk({ shift: "evening", quantity: 2 }).expect(201);
    await pay(100).expect(201);
    await write("/deductions", {
      date: first,
      memberId: member._id,
      amount: 30,
      reason: "Approved deduction",
    }).expect(201);
    const closed = (
      await write("/statements/close", {
        date: first,
        memberId: member._id,
      }).expect(201)
    ).body;
    expect(closed).toMatchObject({
      start: first,
      end: "2025-03-10",
      morning: 10,
      evening: 2,
      quantity: 12,
      amount: 480,
      previousDue: 0,
      payable: 450,
      paid: 100,
      due: 350,
      status: "Partially Paid",
      closed: true,
    });
    await pay(10, first).expect(409);
    await milk({ date: "2025-03-03" }).expect(409);
    await write("/deductions", {
      date: "2025-03-21",
      memberId: member._id,
      amount: 10,
      reason: "Prior-cycle correction",
      direction: "credit",
    }).expect(201);
    await pay(360, "2025-03-22").expect(201);
    const history = (
      await get("/statements", {
        memberId: member._id,
        from: first,
        to: "2025-03-30",
      }).expect(200)
    ).body;
    expect(history.find((x) => x.start === next)).toMatchObject({
      previousDue: 350,
      due: 350,
      paid: 0,
      status: "Unpaid",
    });
    expect(history.find((x) => x.start === "2025-03-21")).toMatchObject({
      previousDue: 350,
      credits: 10,
      paid: 360,
      due: 0,
      status: "Paid",
    });
    expect(history.find((x) => x.start === first)).toEqual(closed);
    expect(cycle("2025-02-28", { cycleStart: first, cycleDays: 10 })).toEqual({
      start: "2025-02-19",
      end: "2025-02-28",
    });
  });

  it("replays identical payment retries once and serializes competing payouts", async () => {
    await rate();
    await milk().expect(201);
    await pay(25, first, { key: null }).expect(422);
    const key = randomUUID();
    const [one, two] = await Promise.all([
      pay(120, first, { key }),
      pay(120, first, { key }),
    ]);
    expect([one.status, two.status]).toEqual([201, 201]);
    expect(one.body.reference).toEqual(two.body.reference);
    await pay(100, first, { key }).expect(409);
    const races = await Promise.all([pay(210), pay(210)]);
    expect(races.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await get("/payments").expect(200)).body).toHaveLength(2);
    expect(
      (await get("/summary", { from: first, to: first }).expect(200)).body,
    ).toMatchObject({ paid: 330, due: 70 });
  });

  it("values sold milk and waste at moving average, links dispatch once, and separates cash from accruals", async () => {
    await rate();
    await milk().expect(201);
    await rate(50, next);
    await milk({ date: next }).expect(201); // 20 L worth INR 900, average INR 45.
    const dispatch = (
      await write("/dispatches", {
        date: next,
        buyer: "Example buyer",
        quantity: 4,
      }).expect(201)
    ).body;
    const saleBody = {
      date: next,
      buyer: "Example buyer",
      quantity: 4,
      dispatchId: dispatch.id,
      received: 100,
      method: "Cash",
    };
    const sale = (await write("/sales", saleBody).expect(201)).body;
    expect(sale).toMatchObject({ amount: 240, received: 100, due: 140 });
    await write("/sales", saleBody).expect(409);
    await write("/buyer-payments", {
      date: next,
      saleId: sale.id,
      amount: 50,
      method: "UPI",
    }).expect(201);
    await write("/buyer-payments", {
      date: next,
      saleId: sale.id,
      amount: 91,
      method: "Cash",
    }).expect(409);
    const waste = {
      date: next,
      shift: "evening",
      quantity: 2,
      reason: "Spillage",
    };
    expect((await write("/waste", waste).expect(201)).body.loss).toBe(90);
    expect(
      (
        await write("/waste", { ...waste, rejected: true, quantity: 1 }).expect(
          201,
        )
      ).body.loss,
    ).toBe(0);
    await write("/sales", {
      date: next,
      buyer: "Example shop",
      quantity: 2,
      rate: 70,
      received: 140,
      method: "Cash",
    }).expect(201);
    const expenses = {
      date: next,
      type: "expense",
      amount: 30,
      category: "Transportation",
      description: "Test route",
      method: "Cash",
    };
    await write("/finance", expenses).expect(201);
    await write("/finance", {
      ...expenses,
      type: "income",
      amount: 10,
      category: "Other Income",
    }).expect(201);
    await write("/finance", {
      ...expenses,
      category: "Farmer Milk Purchase",
    }).expect(422);
    await pay(125, next).expect(201);
    const summary = (
      await get("/summary", { from: next, to: next }).expect(200)
    ).body;
    expect(summary).toMatchObject({
      openingStock: 10,
      stock: 12,
      stockValue: 540,
      quantity: 10,
      sold: 6,
      directSold: 2,
      dispatched: 4,
      wasted: 2,
      rejected: 1,
      wastePercent: 10,
      sales: 380,
      expenses: 30,
      costOfSales: 270,
      wasteCost: 90,
      profit: 0,
      buyerDue: 90,
      payable: 900,
      paid: 125,
      due: 775,
      cashReceived: 300,
      cashPaid: 155,
    });
    expect(
      (await get("/finance", { from: next, to: next }).expect(200)).body,
    ).toHaveLength(5);
    const currentSale = (await get("/sales").expect(200)).body.find(
      (s) => s.id === sale.id,
    );
    expect(currentSale).toMatchObject({ received: 150, due: 90 });
  });

  it("requires reasons for stock adjustments and atomically rolls back negative stock and backdated invalid edits", async () => {
    await rate();
    const delivery = (await milk().expect(201)).body;
    await write("/adjustments", {
      date: first,
      direction: "in",
      quantity: 3,
      rate: 40,
    }).expect(422);
    await write("/adjustments", {
      date: first,
      direction: "in",
      quantity: 3,
      rate: 40,
      reason: "Opening balance",
    }).expect(201);
    await write("/adjustments", {
      date: first,
      direction: "out",
      quantity: 1,
      reason: "Measured shortfall",
    }).expect(201);
    await write("/sales", {
      date: next,
      buyer: "Test shop",
      quantity: 12,
      method: "Cash",
    }).expect(201);
    await write(
      "/collections/" + delivery.id,
      {
        date: first,
        memberId: member._id,
        quantity: 9,
        shift: "morning",
        fat: 4,
        reason: "Correct scale",
      },
      { method: "patch" },
    ).expect(409);
    await write("/waste", {
      date: next,
      shift: "morning",
      quantity: 1,
      reason: "Spillage",
    }).expect(409);
    expect((await get("/waste").expect(200)).body).toHaveLength(0);
    expect((await get("/collections").expect(200)).body[0].quantity).toBe(10);
    expect((await get("/stock").expect(200)).body[0]).toMatchObject({
      balance: 0,
      stockValue: 0,
    });
  });

  it("imports valid historical records atomically after a priced preview", async () => {
    await rate();
    const row = {
      date: first,
      memberCode: member.memberCode,
      shift: "morning",
      quantity: "1.125",
      fat: "3.2",
    };
    const duplicate = { rows: [row, row] };
    expect(
      (await write("/collections/import/preview", duplicate).expect(200)).body
        .valid,
    ).toBe(false);
    await write("/collections/import", duplicate).expect(422);
    expect((await get("/collections").expect(200)).body).toHaveLength(0);
    const complete = { rows: [row, { ...row, shift: "evening" }] };
    const preview = (
      await write("/collections/import/preview", complete).expect(200)
    ).body;
    expect(preview.rows.map((r) => r.amount)).toEqual([45, 45]);
    expect(preview.rows.every((row) => row.ruleId)).toBe(true);
    await write("/collections/import", complete).expect(201);
    expect(
      (await get("/summary", { from: first, to: first }).expect(200)).body,
    ).toMatchObject({ stock: 2.25, due: 90 });
  });

  it("scopes member histories and financial summaries, and limits staff permissions", async () => {
    await rate();
    await milk().expect(201);
    await milk({ memberId: other._id, quantity: 5 }).expect(201);
    await pay(100).expect(201);
    for (const route of [
      "/collections",
      "/statements",
      "/payments",
      "/deductions",
      "/summary",
    ]) {
      await get(route, { memberId: other._id }, farmer).expect(403);
    }
    expect(
      (await get("/collections", {}, farmer).expect(200)).body.map(
        (r) => r.memberId,
      ),
    ).toEqual([member._id]);
    const personal = (
      await get("/summary", { from: first, to: first }, farmer).expect(200)
    ).body;
    expect(personal).toMatchObject({
      quantity: 10,
      totalSupplied: 10,
      paid: 100,
      due: 300,
    });
    expect(personal).not.toHaveProperty("sales");
    await get("/sales", {}, farmer).expect(403);
    await get("/finance", {}, clerk).expect(403);
    await pay(1, first, { actor: clerk }).expect(403);
    await write(
      "/waste",
      { date: first, shift: "morning", quantity: 1, reason: "Spillage" },
      { actor: clerk },
    ).expect(403);
    const staffSummary = (
      await get("/summary", { to: first }, clerk).expect(200)
    ).body;
    expect(staffSummary).not.toHaveProperty("paid");
    expect(staffSummary).not.toHaveProperty("profit");
    expect(staffSummary).not.toHaveProperty("sold");
  });
});
