import { Collection, Payment, Correction, Closed } from "./models.js";
import { getSettings, Member } from "../core/models.js";
import { cycle, dayPlus, today, problem } from "./math.js";

const sum = (rows, field) => rows.reduce((total, row) => total + row[field], 0);

// Payments and corrections post to the cycle of their business date. A balance
// rolls forward once, via the opening amount of the next statement.
export async function statements(
  { memberId, from, to = today() },
  session = null,
) {
  const settings = await getSettings(session);
  const members = await Member.find(memberId ? { _id: memberId } : {})
    .select("memberCode name joinedOn")
    .session(session)
    .lean();
  const query = { date: { $lte: to }, ...(memberId ? { memberId } : {}) };
  const collections = await Collection.find(query)
    .select("memberId date shift ml amountPaise")
    .session(session)
    .lean();
  const payments = await Payment.find(query)
    .select("memberId date amountPaise")
    .session(session)
    .lean();
  const corrections = await Correction.find(query)
    .select("memberId date direction amountPaise")
    .session(session)
    .lean();
  const closed = await Closed.find({
    end: { $lte: to },
    ...(memberId ? { memberId } : {}),
  })
    .session(session)
    .lean();
  const buckets = new Map();
  function bucket(id, date) {
    const { start, end } = cycle(date, settings);
    const memberKey = String(id);
    if (!buckets.has(memberKey)) buckets.set(memberKey, new Map());
    const byDate = buckets.get(memberKey);
    if (!byDate.has(start))
      byDate.set(start, {
        start,
        end,
        collections: [],
        payments: [],
        corrections: [],
      });
    return byDate.get(start);
  }
  for (const row of collections)
    bucket(row.memberId, row.date).collections.push(row);
  for (const row of payments) bucket(row.memberId, row.date).payments.push(row);
  for (const row of corrections)
    bucket(row.memberId, row.date).corrections.push(row);
  for (const row of closed)
    bucket(row.memberId, row.start).snapshot = row.snapshot;
  const out = [];
  for (const member of members) {
    if (member.joinedOn <= to) {
      const periodsWithActivity = buckets.get(String(member._id));
      const earliest =
        from ||
        (periodsWithActivity && [...periodsWithActivity.keys()].sort()[0]) ||
        to;
      const start = cycle(
        earliest < member.joinedOn ? member.joinedOn : earliest,
        settings,
      ).start;
      for (let date = start; date <= to;) {
        const period = bucket(member._id, date);
        date = dayPlus(period.end, 1);
      }
    }
    const periods = buckets.get(String(member._id));
    if (!periods) continue;
    let previous = 0;
    for (const period of [...periods.values()].sort((a, b) =>
      a.start.localeCompare(b.start),
    )) {
      const { start, end } = period;
      const amount = sum(period.collections, "amountPaise");
      const paid = sum(period.payments, "amountPaise");
      const deductions = sum(
        period.corrections.filter((x) => x.direction === "deduction"),
        "amountPaise",
      );
      const credits = sum(
        period.corrections.filter((x) => x.direction === "credit"),
        "amountPaise",
      );
      const payable = previous + amount + credits - deductions;
      const morning = sum(
        period.collections.filter((x) => x.shift === "morning"),
        "ml",
      );
      const evening = sum(
        period.collections.filter((x) => x.shift === "evening"),
        "ml",
      );
      const due = payable - paid;
      const result = period.snapshot ?? {
        id: String(member._id) + "-" + start,
        memberId: String(member._id),
        memberName: member.name,
        memberCode: member.memberCode,
        date: end,
        start,
        end,
        morning: morning / 1000,
        evening: evening / 1000,
        quantity: (morning + evening) / 1000,
        amount: amount / 100,
        previousDue: previous / 100,
        deductions: deductions / 100,
        credits: credits / 100,
        payable: payable / 100,
        paid: paid / 100,
        due: due / 100,
        status:
          due === 0
            ? paid > 0
              ? "Paid"
              : "No amount due"
            : paid > 0
              ? "Partially Paid"
              : "Unpaid",
        closed: false,
      };
      if (!from || end >= from)
        out.push({ ...result, closed: !!period.snapshot });
      previous = period.snapshot ? Math.round(result.due * 100) : due;
    }
  }
  return out.sort(
    (a, b) =>
      b.start.localeCompare(a.start) ||
      a.memberCode.localeCompare(b.memberCode),
  );
}

export async function openPeriod(memberId, date, session) {
  const locked = await Closed.exists({ memberId, end: { $gte: date } }).session(
    session,
  );
  if (locked)
    throw problem(
      409,
      "This date is covered by a closed statement. Post a dated correction in an open cycle.",
    );
}

export async function verifyFarmerBalance(memberId, session) {
  const events = new Map();
  function add(date, value) {
    events.set(date, (events.get(date) || 0) + value);
  }
  const q = { memberId };
  for (const row of await Collection.find(q)
    .select("date amountPaise")
    .session(session)
    .lean())
    add(row.date, row.amountPaise);
  for (const row of await Correction.find(q)
    .select("date direction amountPaise")
    .session(session)
    .lean())
    add(
      row.date,
      row.direction === "credit" ? row.amountPaise : -row.amountPaise,
    );
  for (const row of await Payment.find(q)
    .select("date amountPaise")
    .session(session)
    .lean())
    add(row.date, -row.amountPaise);
  let balance = 0;
  for (const date of [...events.keys()].sort()) {
    balance += events.get(date);
    if (balance < 0)
      throw problem(
        409,
        "This entry would exceed the farmer balance on " + date + ".",
      );
  }
}
