import { z } from "zod";

export const userRoleSchema = z.enum(["admin", "pharmacist", "cashier"]);
export type UserRole = z.infer<typeof userRoleSchema>;

export const moneySchema = z.number().finite().nonnegative();
export const positiveQuantitySchema = z.number().finite().positive();
