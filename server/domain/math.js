import { z } from "zod";

export function problem(status, message) {
  const error = new Error(message);
  error.status = status;
  error.statusCode = status;
  return error;
}

export function today() {
  return new Date(Date.now() + 19800000).toISOString().slice(0, 10);
}

export const validDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const time = Date.parse(value + "T00:00:00Z");
    return (
      Number.isFinite(time) &&
      new Date(time).toISOString().slice(0, 10) === value &&
      value >= "1900-01-01" &&
      value < "2200-01-01"
    );
  }, "Enter a valid date.");
export const postingDate = validDate.refine(
  (value) => value <= today(),
  "Use today or an earlier date.",
);
export const objectId = z
  .string()
  .regex(/^[0-9a-f]{24}$/i, "Choose a valid record.");
export const note = z.string().trim().max(1000).optional().default("");
export const reason = z.string().trim().min(2).max(500);
export const shift = z.enum(["morning", "evening"]);
export const method = z.enum(["Cash", "UPI", "Bank Transfer", "Other"]);

// Convert decimal text directly to integer units. Reject unsupported precision.
export function fixed(value, digits, label, max = 10000000000) {
  const str = String(value).trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(str);
  if (!match || (match[2]?.length ?? 0) > digits) {
    throw problem(
      422,
      label +
        " must be a positive number or zero, with up to " +
        digits +
        " decimal places.",
    );
  }
  const units = Number(match[1] + (match[2] ?? "").padEnd(digits, "0"));
  if (!Number.isSafeInteger(units) || units > max)
    throw problem(422, label + " is too large.");
  return units;
}
export function numeric(digits, label, min, max) {
  return z.union([z.string(), z.number()]).transform((value) => {
    const units = fixed(value, digits, label, max);
    if (units < min) throw problem(422, label + " must be greater than zero.");
    return units;
  });
}
export const litres = numeric(3, "Milk quantity", 1, 1000000000);
export const money = numeric(2, "Amount", 0, 10000000000);
export const positiveMoney = numeric(2, "Amount", 1, 10000000000);
export const price = numeric(2, "Rate", 0, 10000000);
export const percent = numeric(2, "Percentage", 0, 10000);
export function rounded(a, b, divisor) {
  const n =
    (BigInt(a) * BigInt(b) + BigInt(Math.floor(divisor / 2))) / BigInt(divisor);
  const value = Number(n);
  if (!Number.isSafeInteger(value))
    throw problem(422, "Amount exceeds the supported range.");
  return value;
}
export const dayPlus = (date, days) =>
  new Date(Date.parse(date + "T00:00:00Z") + days * 86400000)
    .toISOString()
    .slice(0, 10);
export function cycleRule(date, settings) {
  return (
    settings.cycleSchedule?.findLast((rule) => rule.cycleStart <= date) ||
    settings
  );
}
export function cycle(date, settings) {
  const { cycleStart, cycleDays: days } = cycleRule(date, settings);
  const offset = Math.floor(
    (Date.parse(date + "T00:00:00Z") - Date.parse(cycleStart + "T00:00:00Z")) /
      86400000,
  );
  const start = dayPlus(cycleStart, Math.floor(offset / days) * days);
  return { start, end: dayPlus(start, days - 1) };
}
export function inventoryBalance(movements) {
  let volume = 0,
    value = 0;
  return movements.map((row) => {
    let cost = row.inputCost ?? 0;
    if (row.direction === "in") {
      volume += row.ml;
      value += cost;
    } else {
      if (row.ml > volume)
        throw problem(
          409,
          "There is not enough milk in stock on " +
            row.date +
            ". Check the quantity or date.",
        );
      cost = rounded(value, row.ml, volume);
      volume -= row.ml;
      value -= cost;
    }
    return { row, cost, balanceMl: volume, balanceValue: value };
  });
}
