import { z } from 'zod';

export const invoiceSchema = z.object({
  customer: z.string().min(1, 'Customer is required'),
  amountCents: z.int().positive(),
  dueOn: z.iso.date(),
});

export type InvoiceInput = z.infer<typeof invoiceSchema>;
