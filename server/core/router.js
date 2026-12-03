import express from "express";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { User, AuditLog, audit, getSettings, transaction } from "./models.js";
import { authenticate, authorize, mountAuth, publicUser } from "./auth.js";
import { mountMembers } from "./members.js";
import { cycle, cycleRule, dayPlus, today } from "../domain/math.js";
import {
  read,
  route,
  id,
  httpError,
  editStaff,
  newStaff,
  editSettings,
} from "./validation.js";

const router = express.Router();
const admin = [authenticate, authorize("admin")];
mountAuth(router);
mountMembers(router);

const staffView = (user) => ({
  ...publicUser(user),
  _id: String(user._id),
  createdAt: user.createdAt,
});
router.get(
  "/staff",
  ...admin,
  route(async (_req, res) => {
    const staff = await User.find({ role: "staff" }).sort({ name: 1 });
    res.json(staff.map(staffView));
  }),
);
router.post(
  "/staff",
  ...admin,
  route(async (req, res) => {
    const { password, ...fields } = read(newStaff, req.body);
    const passwordHash = await bcrypt.hash(password, 12);
    const staff = await transaction(async (session) => {
      const [user] = await User.create(
        [{ ...fields, role: "staff", passwordHash }],
        { session },
      );
      await audit(
        req.user,
        "Added staff account",
        "User",
        user.id,
        user.name,
        session,
      );
      return user;
    });
    res.status(201).json(staffView(staff));
  }),
);
router.patch(
  "/staff/:id",
  ...admin,
  route(async (req, res) => {
    const key = id(req.params.id);
    const fields = read(editStaff, req.body);
    const staff = await transaction(async (session) => {
      const user = await User.findOneAndUpdate(
        { _id: key, role: "staff" },
        {
          $set: fields,
          $inc: { sessionVersion: 1 },
          $unset: { resetHash: "", resetExpiresAt: "" },
        },
        { new: true, session, runValidators: true },
      );
      if (!user) throw httpError(404, "Staff account not found.");
      await audit(
        req.user,
        "Updated staff account",
        "User",
        user.id,
        Object.keys(fields).join(", "),
        session,
      );
      return user;
    });
    res.json(staffView(staff));
  }),
);

async function settingsView(record) {
  const inUse = Boolean(
    await mongoose.connection.db
      .collection("dairy_ledger_locks")
      .findOne(
        { _id: "ledger", cycleFrozen: true },
        { projection: { _id: 1 } },
      ),
  );
  const now = today();
  const last = record.cycleSchedule?.at(-1);
  const pending = last?.cycleStart > now ? last : null;
  const current = cycleRule(now, record);
  return {
    ...record.toObject(),
    cycleInUse: inUse,
    cycleEditStart: inUse
      ? (pending?.cycleStart ?? dayPlus(cycle(now, record).end, 1))
      : record.cycleStart,
    cycleEditDays: inUse
      ? (pending?.cycleDays ?? current.cycleDays)
      : record.cycleDays,
    activeCycleDays: current.cycleDays,
  };
}
function scheduleCycle(record, start, days) {
  const last = record.cycleSchedule?.at(-1);
  const now = today();
  if (!start || start <= now || (last && start < last.cycleStart)) {
    throw httpError(
      409,
      "Choose a future cycle start on or after the latest scheduled change.",
    );
  }
  if (cycle(start, record).start !== start) {
    throw httpError(
      409,
      "Use the first day of a future cycle. The next boundary after that date is " +
        dayPlus(cycle(start, record).end, 1) +
        ".",
    );
  }
  if (!days)
    throw httpError(400, "Choose the number of days for the new cycle.");
  if (last?.cycleStart === start) last.cycleDays = days;
  else record.cycleSchedule.push({ cycleStart: start, cycleDays: days });
}
router.get(
  "/settings",
  authenticate,
  route(async (_req, res) => res.json(await settingsView(await getSettings()))),
);
router.patch(
  "/settings",
  ...admin,
  route(async (req, res) => {
    const fields = read(editSettings, req.body);
    const settings = await transaction(async (session) => {
      const includesCycle = "cycleStart" in fields || "cycleDays" in fields;
      let ledgerLock;
      if (includesCycle) {
        ledgerLock = await mongoose.connection.db
          .collection("dairy_ledger_locks")
          .findOneAndUpdate(
            { _id: "ledger" },
            { $inc: { sequence: 1 } },
            { upsert: true, returnDocument: "after", session },
          );
      }
      const record = await getSettings(session);
      const { cycleStart, cycleDays, ...otherFields } = fields;
      let details = Object.keys(fields).join(", ");
      if (ledgerLock?.cycleFrozen) {
        const requestsChange =
          (cycleStart &&
            (cycleStart !== record.cycleStart || cycleStart > today())) ||
          (cycleDays && cycleDays !== record.cycleDays);
        if (requestsChange) {
          scheduleCycle(record, cycleStart, cycleDays);
          details += ", " + cycleDays + " days from " + cycleStart;
        }
        record.set(otherFields);
      } else record.set(fields);
      await record.save({ session });
      await audit(
        req.user,
        "Updated society settings",
        "Settings",
        record.id,
        details,
        session,
      );
      return record;
    });
    res.json(await settingsView(settings));
  }),
);
router.get(
  "/audit",
  ...admin,
  route(async (req, res) => {
    const query = read(
      z
        .object({
          page: z.coerce.number().int().min(1).max(100000).default(1),
          limit: z.coerce.number().int().min(1).max(500).default(100),
        })
        .strict(),
      req.query,
    );
    const logs = await AuditLog.find()
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean();
    res.json(logs);
  }),
);

export default router;
