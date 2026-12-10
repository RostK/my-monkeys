'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { clsx } from 'clsx';
import { useForm } from 'react-hook-form';
import { invoiceSchema, type InvoiceInput } from './invoice-schema';

export function InvoiceForm() {
  const { register, handleSubmit, formState } = useForm<InvoiceInput>({ resolver: zodResolver(invoiceSchema) });
  return (
    <form onSubmit={handleSubmit(() => undefined)}>
      <label>
        Customer
        <input {...register('customer')} className={clsx(formState.errors.customer && 'invalid')} />
      </label>
      <label>
        Amount (cents)
        <input type="number" {...register('amountCents', { valueAsNumber: true })} />
      </label>
      <label>
        Due on
        <input type="date" {...register('dueOn')} />
      </label>
      <button type="submit">Save</button>
    </form>
  );
}
