import { graphql, HttpResponse } from 'msw';

export const handlers = [
  graphql.query('Invoices', () =>
    HttpResponse.json({ data: { invoices: [{ id: 'inv-1', customer: 'Example Ltd', amountCents: 12000, dueOn: '2026-02-01' }] } }),
  ),
];
