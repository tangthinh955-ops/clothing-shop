import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as client from '../../../../shared/api/client';
import type { AdminOrderPaymentsLedger } from '../api/admin-payments.api';
import { OrderPaymentsPanel } from './OrderPaymentsPanel';

afterEach(() => {
  vi.restoreAllMocks();
});

const ORDER_ID = '3f0c4a52-8d2e-4b1f-9a6c-7e5d2b8c1a90';

function makeLedger(overrides: Partial<AdminOrderPaymentsLedger> = {}): AdminOrderPaymentsLedger {
  return {
    summary: {
      paymentStatus: 'UNPAID',
      totalVnd: 730000,
      allocatedVnd: 0,
      receivedVnd: 0,
      remainingVnd: 730000,
      refundObligationVnd: 0,
      refundedVnd: 0,
      openRefundObligationVnd: 0,
      hasExceptions: false,
    },
    payments: [],
    obligations: [],
    ...overrides,
  };
}

function renderPanel(props: Partial<React.ComponentProps<typeof OrderPaymentsPanel>> = {}) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  const onChanged = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <OrderPaymentsPanel
        orderId={ORDER_ID}
        orderMethod="BANK_TRANSFER"
        orderStatus="PENDING"
        orderTotalVnd={730000}
        onChanged={onChanged}
        {...props}
      />
    </QueryClientProvider>,
  );
  return { onChanged };
}

describe('OrderPaymentsPanel', () => {
  it('renders payment summary and records a bank transfer payment via dialog', async () => {
    const user = userEvent.setup();
    const initial = makeLedger();
    const updated = makeLedger({
      summary: {
        paymentStatus: 'PAID',
        totalVnd: 730000,
        allocatedVnd: 730000,
        receivedVnd: 730000,
        remainingVnd: 0,
        refundObligationVnd: 0,
        refundedVnd: 0,
        openRefundObligationVnd: 0,
        hasExceptions: false,
      },
      payments: [
        {
          id: 'pay-1',
          method: 'BANK_TRANSFER',
          amountVnd: 730000,
          receivingAccount: 'VCB 0123456789',
          reference: 'FT26123456',
          receivedAt: '2026-12-19T10:00:00.000Z',
          note: 'Khách chuyển đủ',
          exceptionKind: 'NONE',
          confirmedByName: 'Admin Thử',
          createdAt: '2026-12-19T10:01:00.000Z',
        },
      ],
    });

    let current = initial;
    const request = vi.spyOn(client, 'request').mockImplementation((url, options) => {
      if (url === `/admin/orders/${ORDER_ID}/payments` && options?.method === 'POST') {
        current = updated;
        return Promise.resolve(updated);
      }
      if (url === `/admin/orders/${ORDER_ID}/payments`) {
        return Promise.resolve(current);
      }
      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });

    const { onChanged } = renderPanel();

    expect(await screen.findByText('Chưa thanh toán')).toBeVisible();
    expect(screen.getByText('Đã phân bổ')).toBeVisible();
    expect(screen.getByText('Còn phải thu')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Ghi nhận chuyển khoản' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/Số tiền \(VND\)/)).toHaveValue(730000);

    await user.type(within(dialog).getByLabelText(/Mã giao dịch \/ đối soát/), 'FT26123456');
    await user.type(within(dialog).getByLabelText(/Ghi chú/), 'Khách chuyển đủ');
    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận ghi nhận' }));

    expect(await screen.findByText('Đã thanh toán đủ')).toBeVisible();
    expect(screen.getByText('FT26123456')).toBeVisible();
    expect(request).toHaveBeenCalledWith(
      `/admin/orders/${ORDER_ID}/payments`,
      expect.objectContaining({
        method: 'POST',
        body: { amountVnd: 730000, reference: 'FT26123456', note: 'Khách chuyển đủ' },
      }),
    );
    expect(onChanged).toHaveBeenCalled();
  });

  it('shows exception alert, creates a refund, and transitions refund status', async () => {
    const user = userEvent.setup();
    const withException = makeLedger({
      summary: {
        paymentStatus: 'PAID',
        totalVnd: 730000,
        allocatedVnd: 730000,
        receivedVnd: 800000,
        remainingVnd: 0,
        refundObligationVnd: 70000,
        refundedVnd: 0,
        openRefundObligationVnd: 70000,
        hasExceptions: true,
      },
      payments: [
        {
          id: 'pay-2',
          method: 'BANK_TRANSFER',
          amountVnd: 800000,
          receivingAccount: 'VCB 0123456789',
          reference: 'FT999',
          receivedAt: '2026-12-19T10:00:00.000Z',
          note: null,
          exceptionKind: 'OVERPAYMENT',
          confirmedByName: 'Admin Thử',
          createdAt: '2026-12-19T10:01:00.000Z',
        },
      ],
      obligations: [
        {
          id: 'obl-1',
          reason: 'OVERPAYMENT',
          amountVnd: 70000,
          status: 'OPEN',
          note: 'Khách chuyển dư 70k',
          voidedReason: null,
          createdAt: '2026-12-19T10:01:00.000Z',
          refunds: [],
        },
      ],
    });

    const withPendingRefund = makeLedger({
      ...withException,
      obligations: [
        {
          ...withException.obligations[0]!,
          refunds: [
            {
              id: 'ref-1',
              obligationId: 'obl-1',
              amountVnd: 70000,
              status: 'PENDING',
              reference: 'RF-001',
              note: null,
              refundedAt: null,
              recordedByName: 'Admin Thử',
              createdAt: '2026-12-19T10:05:00.000Z',
            },
          ],
        },
      ],
    });

    const withProcessingRefund = makeLedger({
      ...withException,
      obligations: [
        {
          ...withException.obligations[0]!,
          refunds: [
            {
              ...withPendingRefund.obligations[0]!.refunds[0]!,
              status: 'PROCESSING',
            },
          ],
        },
      ],
    });

    let currentLedger = withException;
    const request = vi.spyOn(client, 'request').mockImplementation((url, options) => {
      if (url === `/admin/orders/${ORDER_ID}/payments`) return Promise.resolve(currentLedger);
      if (url === '/admin/refunds' && options?.method === 'POST') {
        currentLedger = withPendingRefund;
        return Promise.resolve(withPendingRefund);
      }
      if (url === '/admin/refunds/ref-1/status' && options?.method === 'PATCH') {
        currentLedger = withProcessingRefund;
        return Promise.resolve(withProcessingRefund);
      }
      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });

    renderPanel();

    expect(await screen.findByRole('alert')).toHaveTextContent(/Đơn có giao dịch ngoại lệ cần kiểm tra: Thu dư/);
    expect(screen.getByText(/Thu dư · 70\.000/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Tạo lệnh hoàn' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Mã giao dịch hoàn/), 'RF-001');
    await user.click(within(dialog).getByRole('button', { name: 'Tạo lệnh hoàn' }));

    expect(await screen.findByText('Chờ xử lý')).toBeVisible();
    await user.click(await screen.findByRole('button', { name: 'Bắt đầu xử lý' }));

    expect(await screen.findByText('Đang xử lý')).toBeVisible();
    expect(request).toHaveBeenCalledWith(
      '/admin/refunds/ref-1/status',
      expect.objectContaining({ method: 'PATCH', body: { status: 'PROCESSING' } }),
    );
  });

  it('shows error state and retries loading ledger', async () => {
    const user = userEvent.setup();
    vi.spyOn(client, 'request')
      .mockRejectedValueOnce(new client.ApiError('NETWORK_ERROR', 'Không tải được sổ thanh toán.', 0))
      .mockResolvedValueOnce(makeLedger());

    renderPanel({ orderMethod: 'COD', orderStatus: 'SHIPPED' });

    expect(await screen.findByText('Không tải được sổ thanh toán.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tải lại thanh toán' }));

    expect(await screen.findByText('Chưa thanh toán')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Ghi nhận đối soát COD' })).toBeVisible();
  });
});
