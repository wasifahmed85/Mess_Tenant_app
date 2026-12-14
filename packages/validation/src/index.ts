import { z } from "zod";

const id = z.uuid();
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional();
/** Integer poisha. */
export const money = z.number().int().min(0).max(2_000_000_000);
const positiveMoney = money.min(1);
export const isoDate = z.iso.date();
const idempotencyKey = z.string().min(8).max(100).optional();

export const PAY_METHODS = ["CASH", "BKASH", "NAGAD", "BANK", "OTHER"] as const;
export const FUNDS = ["MEAL", "RENT", "UTILITY", "BUA", "GENERAL"] as const;
export const BILL_KINDS = ["RENT", "UTILITY", "BUA", "OTHER"] as const;
export const BAZAR_CATEGORIES = [
  "Rice",
  "Vegetables",
  "Meat",
  "Fish",
  "Eggs",
  "Oil",
  "Spices",
  "Breakfast",
  "Cooking supplies",
  "Other",
] as const;

const password = z.string().min(8, "Password must be at least 8 characters").max(128);
const email = z.email().max(200).transform((v) => v.toLowerCase());
const phone = z
  .string()
  .trim()
  .regex(/^(\+?880|0)1[3-9]\d{8}$/, "Enter a valid Bangladesh mobile number")
  .optional()
  .or(z.literal("").transform(() => undefined));

export const registerSchema = z.object({ name: text(80), email, phone, password });
export const loginSchema = z.object({ email, password: z.string().min(1).max(128) });
export const forgotSchema = z.object({ email });
export const resetSchema = z.object({ token: z.string().min(20), password });
export const verifySchema = z.object({ token: z.string().min(20) });
export const profileSchema = z.object({
  name: text(80).optional(),
  phone,
  currentPassword: z.string().optional(),
  newPassword: password.optional(),
});

export const createTenantSchema = z.object({ name: text(80), address: optionalText(200) });
export const updateTenantSchema = z.object({
  name: text(80).optional(),
  address: optionalText(200),
  regenerateJoinCode: z.boolean().optional(),
});
export const joinSchema = z.object({ code: text(100) });
export const transferOwnerSchema = z.object({ membershipId: id });

export const memberSchema = z.object({
  name: text(80),
  phone,
  room: optionalText(40),
  openingBalance: z.number().int().min(-2_000_000_000).max(2_000_000_000).optional(),
});
export const memberUpdateSchema = memberSchema.partial().extend({
  active: z.boolean().optional(),
  sharesBills: z.boolean().optional(),
  periodId: id.optional(),
});

export const mealTypeSchema = z.object({
  name: text(30),
  weight: z.number().int().min(1).max(1000),
  active: z.boolean().default(true),
});

export const mealSaveSchema = z.object({
  periodId: id,
  entries: z
    .array(
      z.object({
        membershipId: id,
        mealTypeId: id,
        date: isoDate,
        // hundredths: 50 = half a meal
        quantity: z.number().int().min(0).max(2000),
      }),
    )
    .min(1)
    .max(2000),
});

export const bazarItemSchema = z.object({
  name: text(100),
  category: z.enum(BAZAR_CATEGORIES).default("Other"),
  quantity: z.number().positive().max(100000).default(1),
  unit: optionalText(20),
  unitPrice: money.optional(),
  total: positiveMoney,
});
export const bazarSchema = z.object({
  periodId: id,
  shopperId: id,
  purchaseDate: isoDate,
  purchaseTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  paymentSource: z.enum(["MESS_CASH", "PERSONAL"]).default("MESS_CASH"),
  extraCost: money.default(0),
  note: optionalText(500),
  items: z.array(bazarItemSchema).min(1).max(100),
  idempotencyKey,
});
export const voidSchema = z.object({ reason: text(300) });

const txTypes = z.enum(["DEPOSIT", "REFUND", "WITHDRAWAL", "REIMBURSEMENT", "ADJUSTMENT"]);
const signedAmount = z.number().int().min(-2_000_000_000).max(2_000_000_000);

/** Deposits and adjustments may be negative (money taken / balance correction). */
const refineTxAmount = <T extends { type: z.infer<typeof txTypes>; amount: number; note?: string | null }>(schema: z.ZodType<T>) =>
  schema
    .refine((v) => v.amount !== 0, { path: ["amount"], message: "Amount cannot be zero" })
    .refine((v) => v.type === "ADJUSTMENT" || v.type === "DEPOSIT" || v.amount > 0, {
      path: ["amount"],
      message: "Amount must be positive",
    })
    .refine((v) => v.type !== "ADJUSTMENT" || !!v.note, { path: ["note"], message: "Adjustments need a reason" });

export const transactionSchema = refineTxAmount(
  z.object({
    periodId: id,
    membershipId: id,
    type: txTypes,
    fund: z.enum(FUNDS).default("GENERAL"),
    amount: signedAmount,
    method: z.enum(PAY_METHODS).default("CASH"),
    reference: optionalText(80),
    note: optionalText(300),
    date: isoDate,
    idempotencyKey,
  }),
);

export const transactionUpdateSchema = refineTxAmount(
  z.object({
    membershipId: id,
    type: txTypes,
    fund: z.enum(FUNDS),
    amount: signedAmount,
    method: z.enum(PAY_METHODS),
    reference: optionalText(80),
    note: optionalText(300),
    date: isoDate,
  }),
);

const amounts = z.record(id, z.number().int().min(0));
export const allocationSchema = z.discriminatedUnion("method", [
  z.object({ method: z.literal("EQUAL"), memberIds: z.array(id).optional() }),
  z.object({ method: z.literal("CUSTOM"), amounts }),
  z.object({ method: z.literal("PERCENTAGE"), basisPoints: amounts }),
  z.object({ method: z.literal("WEIGHTED"), weights: amounts }),
]);
export const billSchema = z.object({
  periodId: id,
  kind: z.enum(BILL_KINDS),
  category: text(60),
  amount: positiveMoney,
  billDate: isoDate,
  dueDate: isoDate.optional(),
  allocation: allocationSchema.default({ method: "EQUAL" }),
  note: optionalText(300),
  /** Records a full payment at once. */
  paidNow: z.object({ source: z.enum(["MESS_CASH", "PERSONAL"]), payerId: id.optional() }).optional(),
  idempotencyKey,
});
export const billUpdateSchema = billSchema.omit({ periodId: true, paidNow: true, idempotencyKey: true }).partial();
export const billPaymentSchema = z.object({
  amount: positiveMoney,
  source: z.enum(["MESS_CASH", "PERSONAL"]).default("MESS_CASH"),
  payerId: id.optional(),
  date: isoDate,
});

/** Member (or manager on their behalf) marks a share of a bill as paid. */
export const billSettleSchema = z.object({
  membershipId: id.optional(),
  date: isoDate.optional(),
});

export const nominateSchema = z.object({ periodId: id, nomineeId: id, notes: optionalText(500) });
export const respondSchema = z.object({ accept: z.boolean() });
export const appointSchema = z.object({ periodId: id, membershipId: id });
export const reopenSchema = z.object({ reason: text(300) });

/** Manager assigns who may edit room rent / bua bills this month. Null clears the assignee. */
export const billAssigneesSchema = z.object({
  periodId: id,
  rentAssigneeId: id.nullable().optional(),
  buaAssigneeId: id.nullable().optional(),
});

export type AllocationBody = z.infer<typeof allocationSchema>;
export type BazarBody = z.input<typeof bazarSchema>;
export type BillBody = z.input<typeof billSchema>;
export type TransactionBody = z.input<typeof transactionSchema>;
