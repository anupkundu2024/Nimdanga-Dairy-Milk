import { z } from "zod";
import { businessDate } from "./models.js";

export function httpError(status, message) {
  return Object.assign(new Error(message), { status, statusCode: status });
}

export function read(schema, input) {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw httpError(400, `${issue.path.join(".") || "Form"}: ${issue.message}`);
}

export const route = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);
export const objectId = z
  .string()
  .regex(/^[a-f\d]{24}$/i, "Choose a valid record.");
export const id = (value) => read(objectId, value);
const text = (max) => z.string().trim().max(max);
const name = text(100).min(2, "Enter at least two characters.");
export const password = z
  .string()
  .min(10, "Use at least 10 characters.")
  .max(72)
  .refine((value) => Buffer.byteLength(value) <= 72, "Use up to 72 bytes.");
export const login = text(80)
  .min(3)
  .regex(/^[\w@.+-]+$/, "Use letters, numbers, or @ . + - _.")
  .transform((value) => value.toLowerCase())
  .refine((value) => !/^nd-\d+$/i.test(value), "Member ID names are reserved.");
const phone = text(25)
  .regex(/^\+?[\d\s()-]+$/, "Enter a mobile number.")
  .transform((value) => value.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, ""))
  .pipe(z.string().regex(/^\d{10,15}$/, "Enter a valid mobile number."));
export const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return (
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    );
  }, "Enter a real calendar date.");

const picture = text(180000).refine((value) => {
  if (!value) return true;
  if (/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/i.test(value))
    return true;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}, "Use an HTTPS image URL or a small PNG, JPEG, or WebP photo.");

const memberFields = z
  .object({
    name,
    mobile: phone,
    address: text(350).optional(),
    joinedOn: calendarDate
      .refine(
        (value) => value <= businessDate(),
        "Joining date cannot be in the future.",
      )
      .optional(),
    photo: picture.optional(),
    paymentDetails: text(500).optional(),
    notes: text(1000).optional(),
  })
  .strict();
export const newMember = memberFields.extend({ password: password.optional() });
export const editMember = memberFields
  .partial()
  .extend({ suspended: z.boolean().optional() })
  .refine(
    (value) => Object.keys(value).length > 0,
    "Choose a field to change.",
  );
export const importMember = memberFields.pick({
  name: true,
  mobile: true,
  address: true,
  joinedOn: true,
  notes: true,
});
export const newStaff = z
  .object({
    name,
    login,
    password,
    canSell: z.boolean().optional(),
    canWaste: z.boolean().optional(),
  })
  .strict();
export const editStaff = newStaff
  .omit({ password: true })
  .partial()
  .extend({ active: z.boolean().optional() })
  .refine(
    (value) => Object.keys(value).length > 0,
    "Choose a field to change.",
  );
export const editSettings = z
  .object({
    societyName: name,
    address: text(350),
    phone: text(30),
    logo: picture,
    receiptFooter: text(350),
    cycleStart: calendarDate.refine(
      (value) => value >= "1900-01-01" && value < "2200-01-01",
      "Choose a date from 1900 to 2199.",
    ),
    cycleDays: z.number().int().min(1).max(366),
    inactivityDays: z.number().int().min(1).max(3650),
    enableSnf: z.boolean(),
    enableMilkType: z.boolean(),
  })
  .strict()
  .partial()
  .refine(
    (value) => Object.keys(value).length > 0,
    "Choose a setting to change.",
  );
