import mongoose from "mongoose";

const { Schema } = mongoose;
const options = { timestamps: true, versionKey: false };
const idOf = (ref, required = false) => ({
  type: Schema.Types.ObjectId,
  ref,
  required,
});

const userSchema = new Schema(
  {
    login: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      unique: true,
    },
    name: { type: String, required: true },
    role: { type: String, enum: ["admin", "staff", "member"], required: true },
    memberId: { ...idOf("Member"), unique: true, sparse: true },
    passwordHash: { type: String, select: false },
    sessionVersion: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
    canSell: { type: Boolean, default: false },
    canWaste: { type: Boolean, default: false },
    resetHash: { type: String, select: false },
    resetExpiresAt: { type: Date, select: false },
  },
  options,
);
userSchema.index(
  { role: 1 },
  { unique: true, partialFilterExpression: { role: "admin" } },
);
userSchema.index({ resetHash: 1 }, { unique: true, sparse: true });

const memberSchema = new Schema(
  {
    memberCode: { type: String, required: true, unique: true },
    userId: { ...idOf("User", true), unique: true },
    name: { type: String, required: true },
    mobile: { type: String, required: true, unique: true },
    address: { type: String, default: "" },
    joinedOn: { type: String, required: true },
    lastMilkDate: { type: String, default: null },
    suspended: { type: Boolean, default: false },
    photo: { type: String, default: "" },
    paymentDetails: { type: String, default: "" },
    notes: { type: String, default: "" },
  },
  options,
);
memberSchema.index({ name: 1 });
memberSchema.index({ lastMilkDate: 1 });

export function businessDate(instant = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

export function memberStatus(member, settings, asOf = businessDate()) {
  if (member.suspended) return "Suspended";
  const elapsed =
    (Date.parse(asOf) - Date.parse(member.lastMilkDate || member.joinedOn)) /
    86400000;
  return elapsed >= settings.inactivityDays ? "Inactive" : "Active";
}

const settingsSchema = new Schema(
  {
    _id: { type: String, default: "society" },
    societyName: { type: String, default: "Nimdanga Dairy Society" },
    address: { type: String, default: "Nimdanga, West Bengal, India" },
    phone: { type: String, default: "" },
    logo: { type: String, default: "" },
    receiptFooter: { type: String, default: "" },
    cycleDays: { type: Number, default: 10, min: 1, max: 366 },
    cycleSchedule: [
      {
        _id: false,
        cycleStart: { type: String, required: true },
        cycleDays: { type: Number, required: true, min: 1, max: 366 },
      },
    ],
    cycleStart: {
      type: String,
      default: () => `${businessDate().slice(0, 7)}-01`,
    },
    inactivityDays: { type: Number, default: 30, min: 1, max: 3650 },
    enableSnf: { type: Boolean, default: false },
    enableMilkType: { type: Boolean, default: false },
  },
  options,
);

const auditSchema = new Schema(
  {
    actor: idOf("User"),
    actorName: { type: String, default: "System" },
    action: { type: String, required: true },
    entity: { type: String, required: true },
    entityId: { type: String, default: "" },
    details: { type: String, default: "" },
  },
  options,
);
auditSchema.index({ createdAt: -1 });

export const User = mongoose.model("User", userSchema);
export const Member = mongoose.model("Member", memberSchema);
export const Settings = mongoose.model("Settings", settingsSchema);
export const AuditLog = mongoose.model("AuditLog", auditSchema);
export const Counter = mongoose.model(
  "CoreCounter",
  new Schema(
    { _id: String, sequence: { type: Number, default: 0 } },
    { versionKey: false },
  ),
);

export async function getSettings(session = null) {
  const existing = await Settings.findById("society").session(session);
  if (existing) return existing;
  return Settings.findByIdAndUpdate(
    "society",
    { $setOnInsert: { _id: "society" } },
    { new: true, upsert: true, setDefaultsOnInsert: true, session },
  );
}

export async function audit(
  actor,
  action,
  entity,
  id,
  details = "",
  session = null,
) {
  await AuditLog.create(
    [
      {
        actor: actor?.id,
        actorName: actor?.name || "System",
        action,
        entity,
        entityId: String(id),
        details,
      },
    ],
    { session },
  );
}

export function transaction(work) {
  return mongoose.connection.transaction(work, {
    readPreference: "primary",
    readConcern: { level: "snapshot" },
    writeConcern: { w: "majority" },
  });
}
