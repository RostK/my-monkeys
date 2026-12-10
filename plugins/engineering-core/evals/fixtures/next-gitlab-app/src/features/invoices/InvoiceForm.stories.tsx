import type { Meta, StoryObj } from '@storybook/nextjs';
import { InvoiceForm } from './InvoiceForm';

const meta: Meta<typeof InvoiceForm> = { component: InvoiceForm };
export default meta;

export const Empty: StoryObj<typeof InvoiceForm> = {};
