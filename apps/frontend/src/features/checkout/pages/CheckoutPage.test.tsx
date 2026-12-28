import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../../../shared/api/client';
import { checkoutApi } from '../api/checkout.api';
import { CartProvider, useCart } from '../../cart/CartProvider';
import { CART_STORAGE_KEY } from '../../cart/cart-store';
import { OrderSubmissionProvider } from '../OrderSubmissionProvider';
import { CheckoutPage } from './CheckoutPage';

const variantA = '17bfecab-9df4-4de4-bd91-3c11116fca5b';
const variantB = '98d3a8f8-8ac2-4a54-b9e4-34d3fcb8816f';
const variantExtra = '24d0b13c-6a83-4bbf-9c05-4b1b9e9db93f';

const serverNow = () => new Date();
const quoteResponse = (overrides: Record<string, unknown> = {}) => {
  const now = serverNow();
  return {
    quoteId: 'quote-1', method: 'COD', currency: 'VND',
    items: [
      { variantId: variantA, productName: 'Áo cotton', sku: 'AO-A', size: 'M', color: 'đen',
        unitPriceVnd: 200000, quantity: 2, lineTotalVnd: 400000 },
      { variantId: variantB, productName: 'Quần jean', sku: 'JEAN-B', size: 'L', color: 'xanh',
        unitPriceVnd: 300000, quantity: 1, lineTotalVnd: 300000 },
    ],
    subtotal: 700000, shippingFee: 30000, total: 730000, settingsVersion: 0,
    serverNow: now.toISOString(), expiresAt: new Date(now.getTime() + 15 * 60000).toISOString(),
    ...overrides,
  };
};

function seed(items: { variantId: string; quantity: number }[]) {
  window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify({ schemaVersion: 1, items }));
}

// Cart mutations from the test: the page itself has no edit controls on purpose.
function CartControls() {
  const cart = useCart();
  return <div>
    <button onClick={() => { cart.addItem(variantA, 2); cart.addItem(variantB, 1); }}>thêm-giỏ-mới</button>
    <button onClick={() => cart.updateQuantity(cart.items[0]!.variantId, cart.items[0]!.quantity + 1)}>tăng-số-lượng</button>
    <button onClick={() => { for (const line of [...cart.items]) cart.removeItem(line.variantId); }}>xóa-hết</button>
  </div>;
}

function RouteControls() {
  const navigate = useNavigate();
  return <div>
    <button onClick={() => navigate('/shop')}>đi-shop</button>
    <button onClick={() => navigate('/checkout')}>về-checkout</button>
  </div>;
}

function ShopProbe() {
  const navigate = useNavigate();
  return <div>
    Trang cửa hàng
    <button onClick={() => navigate('/checkout')}>về-checkout</button>
  </div>;
}

function OrderDetailProbe() {
  const location = useLocation();
  return <div>Trang đơn chi tiết {location.pathname}{location.hash}</div>;
}

function renderPage(items: { variantId: string; quantity: number }[] = [
  { variantId: variantA, quantity: 2 }, { variantId: variantB, quantity: 1 }]) {
  seed(items);
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {/* Providers sit ABOVE the routes exactly like the real App — the captured command must
        survive route changes (m4.3.1 review fix 4). */}
    <MemoryRouter initialEntries={['/checkout']}>
      <CartProvider><OrderSubmissionProvider>
        <Routes>
          <Route path="checkout" element={<><CartControls /><RouteControls /><CheckoutPage /></>} />
          <Route path="shop" element={<ShopProbe />} />
          <Route path="orders/:code" element={<OrderDetailProbe />} />
        </Routes>
      </OrderSubmissionProvider></CartProvider>
    </MemoryRouter>
  </QueryClientProvider>);
}

/** Picks a province from the searchable list; typed search text alone is never a selection. */
async function fillProvince(name: string) {
  const combobox = screen.getByRole('combobox', { name: 'Tỉnh/thành' });
  // Typing implies focus; MUI resets an unfocused input to the selected value, which would make a
  // province switch look like a no-op in tests (real shoppers always focus the input first).
  fireEvent.focus(combobox);
  fireEvent.change(combobox, { target: { value: name } });
  fireEvent.keyDown(combobox, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name }));
  return combobox;
}

async function fillWard(name: string) {
  const combobox = screen.getByRole('combobox', { name: 'Phường/xã/đặc khu' });
  fireEvent.focus(combobox);
  fireEvent.change(combobox, { target: { value: name } });
  fireEvent.keyDown(combobox, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name }));
  return combobox;
}

beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(checkoutApi, 'publicSettings').mockResolvedValue({
    shippingFeeVnd: 30000,
    bankDeadlineMinutes: 120,
    bankTransferAvailable: false,
  });
});
afterEach(() => vi.restoreAllMocks());

describe('checkout quote page', () => {
  async function acceptQuoteAndFillForm(mockBodies: unknown[]) {
    const request = vi.spyOn(client, 'request');
    let call = 0;
    request.mockImplementation((reqPath: string, options?: { method?: string }) => {
      const body = mockBodies[Math.min(call, mockBodies.length - 1)];
      call += 1;
      return body instanceof Error ? Promise.reject(body) : Promise.resolve(body);
    });
    renderPage();
    expect(await screen.findByText('Thông tin nhận hàng')).toBeVisible(); // quoted on arrival, no extra tap
    for (const [label, value] of [
      ['Họ tên', 'Nguyễn Thử'], ['Số điện thoại', '0901234567'],
      ['Địa chỉ cụ thể', '12 Nguyễn Huệ'],
    ] as const) fireEvent.change(screen.getByLabelText(label), { target: { value } });
    await fillProvince('TP. Hồ Chí Minh');
    await fillWard('Phường Bến Thành');
    return request;
  }

  it('places a COD order without login, shows the code and clears the matching cart', async () => {
    const request = await acceptQuoteAndFillForm([
      quoteResponse(), // quote
      { order: { code: 'AB23456789CD', status: 'PENDING', method: 'COD', currency: 'VND',
        items: quoteResponse().items, subtotal: 700000, shippingFee: 30000, total: 730000 },
        lookupToken: 'a'.repeat(32) },
    ]);
    expect(document.title).toBe('Đặt hàng COD | ADECY');
    expect(screen.queryByText(/AO-A|JEAN-B/)).not.toBeInTheDocument(); // the quote names size and colour, not SKUs
    const button = screen.getByRole('button', { name: 'Đặt hàng COD' });
expect(button).toBeEnabled(); // the filled draft and the accepted quote unlock the submit
    await userEvent.click(button);
    expect(await screen.findByText(/Đã tạo đơn hàng COD/)).toBeVisible();
    expect(screen.getByText('AB23456789CD')).toBeVisible();
    expect(screen.getByText(/Chờ xác nhận/)).toBeVisible();
    expect(screen.getByText(/chưa thu tiền/)).toBeVisible();
    expect(screen.queryByText(/AO-A|JEAN-B/)).not.toBeInTheDocument();
    // Only the confirmation is left: no outdated quote, no quote action above the success.
    expect(screen.getAllByText(/730\.000/)).toHaveLength(1);
    expect(screen.queryByText(/KHÔNG CÒN ÁP DỤNG|Giỏ đã thay đổi/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /báo giá/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đặt hàng COD' })).not.toBeInTheDocument();
    // The confirmation stays on screen; the matching cart is cleared underneath it.
    await waitFor(() => {
      const stored = JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY)!);
      expect(stored.items).toEqual([]);
    });
    // The cart was the ordered one and has been emptied: nothing claims it was kept.
    expect(screen.queryByText(/vẫn được giữ nguyên/)).not.toBeInTheDocument();
    const post = request.mock.calls.find(([, options]) => options?.method === 'POST' && JSON.stringify(options?.body).includes('quoteId'));
    expect(post).toBeTruthy();
  });

  it('shows the private access link buttons and opens /orders/:code with the fragment token', async () => {
    const token = 'A'.repeat(32);
    await acceptQuoteAndFillForm([
      quoteResponse(), // quote
      { order: { code: 'AB23456789CD', status: 'PENDING', method: 'COD', currency: 'VND',
        items: quoteResponse().items, subtotal: 700000, shippingFee: 30000, total: 730000 },
        lookupToken: token },
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
    expect(await screen.findByText(/Đã tạo đơn hàng COD/)).toBeVisible();
    // M4.4.1: the confirmation exposes the private link once. It is also printed in a read-only
    // field, because in-app browsers often block the clipboard.
    expect(screen.getByRole('link', { name: 'Xem đơn hàng' })).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Link riêng của đơn' }))
      .toHaveValue(`${window.location.origin}/orders/AB23456789CD#t=${token}`);
    expect(screen.queryByRole('button', { name: 'Chia sẻ link' })).not.toBeInTheDocument(); // no Web Share here
    await userEvent.click(screen.getByRole('button', { name: 'Sao chép link riêng' }));
    expect(await screen.findByText(/Không sao chép được tự động/)).toBeVisible();
    // M4.4.2: the recovery path is announced on the confirmation as well.
    expect(screen.getByRole('link', { name: 'Tra cứu bằng mã đơn và số điện thoại' }))
      .toHaveAttribute('href', '/orders/lookup');
    await userEvent.click(screen.getByRole('link', { name: 'Xem đơn hàng' }));
    // The fragment token travels in the address; the path query stays free of it.
    expect(await screen.findByText(/Trang đơn chi tiết \/orders\/AB23456789CD/)).toBeVisible();
    expect(screen.getByText(/#t=A{32}/)).toBeInTheDocument();
  });

  it('keeps a cart edited during the submission and says so on the confirmation', async () => {
    let finish: (value: unknown) => void = () => undefined;
    const request = await acceptQuoteAndFillForm([quoteResponse()]);
    request.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
    await userEvent.click(screen.getByRole('button', { name: 'tăng-số-lượng' })); // edited while pending
    await act(async () => { finish({ order: { code: 'QR23456789ST', status: 'PENDING', method: 'COD', currency: 'VND',
      items: quoteResponse().items, subtotal: 700000, shippingFee: 30000, total: 730000 } }); });
    expect(await screen.findByText(/vẫn được giữ nguyên/)).toBeVisible();
    expect(JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY)!).items).toHaveLength(2);
  });

  it('offers the phone share sheet for the private link where the browser has one', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    try {
      await acceptQuoteAndFillForm([quoteResponse(), { order: { code: 'AB23456789CD', status: 'PENDING', method: 'COD',
        currency: 'VND', items: quoteResponse().items, subtotal: 700000, shippingFee: 30000, total: 730000 },
        lookupToken: 'B'.repeat(32) }]);
      await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Chia sẻ link' }));
      expect(share).toHaveBeenCalledWith(expect.objectContaining({
        url: `${window.location.origin}/orders/AB23456789CD#t=${'B'.repeat(32)}` }));
    } finally {
      Reflect.deleteProperty(navigator, 'share');
    }
  });

  it('stays quiet until the shopper leaves a field, then points to the first problem on submit', async () => {
    const request = vi.spyOn(client, 'request').mockResolvedValue(quoteResponse());
    renderPage();
    expect(await screen.findByText('Thông tin nhận hàng')).toBeVisible();
    expect(screen.queryByText('Họ tên từ 2 đến 120 ký tự.')).not.toBeInTheDocument(); // nothing red on arrival
    const name = screen.getByLabelText('Họ tên');
    fireEvent.blur(name);
    expect(await screen.findByText('Họ tên từ 2 đến 120 ký tự.')).toBeVisible();
    expect(screen.queryByText('Số điện thoại Việt Nam chưa hợp lệ.')).not.toBeInTheDocument(); // untouched field
    const button = screen.getByRole('button', { name: 'Đặt hàng COD' });
    expect(button).toBeEnabled();
    await userEvent.click(button);
    expect(await screen.findByText(/Thông tin nhận hàng chưa hợp lệ/)).toBeVisible();
    expect(screen.getByText('Số điện thoại Việt Nam chưa hợp lệ.')).toBeVisible();
    expect(name).toHaveFocus();
    expect(request.mock.calls.some(([path]) => path === '/orders')).toBe(false); // nothing sent
  });

  it('keeps the typed address while the shopper goes back to edit the cart', async () => {
    vi.spyOn(client, 'request').mockResolvedValue(quoteResponse());
    renderPage();
    fireEvent.change(await screen.findByLabelText('Họ tên'), { target: { value: 'Nguyễn Thử' } });
    fireEvent.change(screen.getByLabelText('Địa chỉ cụ thể'), { target: { value: '12 Nguyễn Huệ' } });
    await userEvent.click(screen.getByRole('button', { name: 'đi-shop' }));
    expect(await screen.findByText('Trang cửa hàng')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'về-checkout' }));
    expect(await screen.findByLabelText('Họ tên')).toHaveValue('Nguyễn Thử');
    expect(screen.getByLabelText('Địa chỉ cụ thể')).toHaveValue('12 Nguyễn Huệ');
  });

  it('does not fabricate an access link for a replay answer without a token', async () => {
    await acceptQuoteAndFillForm([
      quoteResponse(), // quote
      { order: { code: 'EF23456789GH', status: 'PENDING', method: 'COD', currency: 'VND',
        items: quoteResponse().items, subtotal: 700000, shippingFee: 30000, total: 730000 }, replay: true },
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
    expect(await screen.findByText('EF23456789GH')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Xem đơn hàng' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sao chép link riêng' })).not.toBeInTheDocument();
    // M4.4.2: a replay without a token still leaves the customer the lookup path.
    expect(screen.getByRole('link', { name: 'Tra cứu bằng mã đơn và số điện thoại' }))
      .toHaveAttribute('href', '/orders/lookup');
  });

  it('keeps the draft and shows the server reason on a definite failure, then allows a new intent', async () => {
    const conflict = new client.ApiError('QUOTE_CHANGED', 'Báo giá đã hết hạn. Hãy lấy báo giá mới.', 409,
      [{ field: 'contact.phone', message: 'Số điện thoại Việt Nam chưa hợp lệ.' }]);
    await acceptQuoteAndFillForm([quoteResponse(), conflict, quoteResponse(),
      { order: { code: 'CD23456789AB', status: 'PENDING', method: 'COD', currency: 'VND',
        items: quoteResponse().items, subtotal: 700000, shippingFee: 30000, total: 730000 } }]);
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
    expect(await screen.findByText('Báo giá đã hết hạn. Hãy lấy báo giá mới.')).toBeVisible();
    expect(screen.getByLabelText('Họ tên')).toHaveValue('Nguyễn Thử'); // draft kept
    await userEvent.click(screen.getByRole('button', { name: 'Cập nhật báo giá' })); // re-quote after QUOTE_CHANGED
    await screen.findByText('Thông tin nhận hàng');
    expect(screen.getByLabelText('Họ tên')).toHaveValue('Nguyễn Thử'); // draft survives the re-quote
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
    expect(await screen.findByText(/Đã tạo đơn hàng COD/)).toBeVisible(); // fresh key, new intent
  });

  it('routes a lost response through Gửi lại with the captured command and warns on reload', async () => {
    const lost = new client.ApiError('NETWORK_ERROR', 'Không thể kết nối. Vui lòng kiểm tra mạng và thử lại.', 0);
    const request = await acceptQuoteAndFillForm([quoteResponse(), lost,
      { order: { code: 'EF23456789GH', status: 'PENDING', method: 'COD', currency: 'VND',
        items: quoteResponse().items, subtotal: 700000, shippingFee: 30000, total: 730000 } }]);
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
    expect(await screen.findByText(/Đơn có thể đã được tạo từ lần gửi trước/)).toBeVisible();
    // Review fix 4: the unclear outcome replaces the form — the captured command survives alone.
    expect(screen.queryByLabelText('Họ tên')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Gửi lại' }));
    expect(await screen.findByText(/Đã tạo đơn hàng COD/)).toBeVisible();
    const posts = request.mock.calls.filter(([path, options]) => path === '/orders'
      && (options as { method?: string } | undefined)?.method === 'POST');
    expect(posts).toHaveLength(2); // same command resent exactly once
    const keys = posts.map((post) => (post[1] as { idempotencyKey?: string }).idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
  });

  it('keeps the unclear outcome alive across quote expiry, cart edits, an empty cart and route changes', async () => {
    const lost = new client.ApiError('NETWORK_ERROR', 'Không thể kết nối. Vui lòng kiểm tra mạng và thử lại.', 0);
    // While the outcome is unclear the quote UI stays suppressed regardless of the quote hook's
    // phase — expiry, cart edits, an empty cart and route changes must not unlock it (review fix 4).
    await acceptQuoteAndFillForm([quoteResponse(), lost, lost]);
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
    expect(await screen.findByText(/Đơn có thể đã được tạo từ lần gửi trước/)).toBeVisible();
    // The quote expires: the unknown block and Gửi lại survive it, and no new quote may be
    // fetched while the outcome is still unclear (m4.3.1 review fix 4).
    expect(screen.queryByRole('button', { name: 'Cập nhật báo giá' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gửi lại' })).toBeVisible();
    // No new quote may be fetched while the outcome is unclear.
    expect(screen.queryByRole('button', { name: 'Lấy báo giá' })).not.toBeInTheDocument();
    // The cart empties: the unknown block still owns the page.
    await userEvent.click(screen.getByRole('button', { name: 'xóa-hết' }));
    expect(screen.getByRole('button', { name: 'Gửi lại' })).toBeVisible();
    // A route change and back: the captured command is untouched.
    await userEvent.click(screen.getByRole('button', { name: 'đi-shop' }));
    expect(await screen.findByText('Trang cửa hàng')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'về-checkout' }));
    expect(screen.getByRole('button', { name: 'Gửi lại' })).toBeVisible();
    // The retry still works against the original command once the network is back.
    vi.mocked(client.request).mockResolvedValueOnce({ order: { code: 'GH23456789IJ', status: 'PENDING', method: 'COD',
      currency: 'VND', items: quoteResponse().items, subtotal: 700000, shippingFee: 30000, total: 730000 } });
    await userEvent.click(screen.getByRole('button', { name: 'Gửi lại' }));
    expect(await screen.findByText(/Đã tạo đơn hàng COD/)).toBeVisible();
    expect(screen.getByText('GH23456789IJ')).toBeVisible();
  });

  it('keeps the command unknown when a retry hits the rate limiter instead of pretending failure', async () => {
    const lost = new client.ApiError('NETWORK_ERROR', 'Không thể kết nối. Vui lòng kiểm tra mạng và thử lại.', 0);
    const limited = new client.ApiError('RATE_LIMITED', 'Thao tác quá nhanh. Vui lòng thử lại sau.', 429);
    await acceptQuoteAndFillForm([quoteResponse(), lost, limited,
      { order: { code: 'IJ23456789KL', status: 'PENDING', method: 'COD', currency: 'VND',
        items: quoteResponse().items, subtotal: 700000, shippingFee: 30000, total: 730000 } }]);
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
    expect(await screen.findByText(/Đơn có thể đã được tạo từ lần gửi trước/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Gửi lại' }));
    expect(await screen.findByText('Hệ thống đang quá tải. Vui lòng đợi một lúc rồi bấm “Gửi lại”.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Gửi lại' })).toBeVisible(); // still unknown, command kept
    await userEvent.click(screen.getByRole('button', { name: 'Gửi lại' }));
    expect(await screen.findByText(/Đã tạo đơn hàng COD/)).toBeVisible();
  });

  it('ends the confirmed intent on Tiếp tục mua sắm so a fresh cart can check out normally', async () => {
    const request = await acceptQuoteAndFillForm([quoteResponse(),
      { order: { code: 'KL23456789MN', status: 'PENDING', method: 'COD', currency: 'VND',
        items: quoteResponse().items, subtotal: 700000, shippingFee: 30000, total: 730000 } }]);
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' })); // place the order
    expect(await screen.findByText(/Đã tạo đơn hàng COD/)).toBeVisible();
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY)!).items).toEqual([]); // matching cart cleared
    });
    await userEvent.click(screen.getByRole('button', { name: 'Tiếp tục mua sắm' }));
    expect(await screen.findByText('Trang cửa hàng')).toBeVisible(); // intent consumed, navigated away
    // The shopper builds a brand-new cart identical to the old order — the old result must not
    // touch it (m4.3.1 review fix 6).
    vi.mocked(client.request).mockResolvedValueOnce(quoteResponse());
    await userEvent.click(screen.getByRole('button', { name: 'về-checkout' }));
    await userEvent.click(screen.getByRole('button', { name: 'thêm-giỏ-mới' }));
    expect(await screen.findByText('Thông tin nhận hàng')).toBeVisible();
    expect(screen.getByLabelText('Họ tên')).toHaveValue(''); // the placed order's draft is gone
    expect(screen.queryByText(/Đã tạo đơn hàng COD/)).not.toBeInTheDocument();
    for (const [label, value] of [
      ['Họ tên', 'Khách mới'], ['Số điện thoại', '0987654321'],
      ['Địa chỉ cụ thể', '99 Đường mới'],
    ] as const) fireEvent.change(screen.getByLabelText(label), { target: { value } });
    await fillProvince('Hà Nội');
    await fillWard('Phường Hoàn Kiếm');
    vi.mocked(client.request).mockResolvedValueOnce({ order: { code: 'MN23456789OP', status: 'PENDING', method: 'COD',
      currency: 'VND', items: quoteResponse().items, subtotal: 700000, shippingFee: 30000, total: 730000 } });
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
    expect(await screen.findByText('MN23456789OP')).toBeVisible(); // a new order, not the old confirmation
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY)!).items).toEqual([]); // cleared for THIS command
    });
    expect(request.mock.calls.filter(([, options]) => options?.method === 'POST' && JSON.stringify(options?.body).includes('quoteId')).length).toBe(2);
  });


  it('clears a server field error when its field is edited and shows a fresh error on retry', async () => {
    const fieldError = () => new client.ApiError('VALIDATION_ERROR', 'Thông tin chưa hợp lệ.', 400,
      [{ field: 'address.addressLine', message: 'Địa chỉ cụ thể từ 5 đến 255 ký tự.' }]);
    const request = await acceptQuoteAndFillForm([
      quoteResponse(),
      fieldError(),
      fieldError(),
      { order: { code: 'AB23456789CD', status: 'PENDING', method: 'COD', currency: 'VND',
        items: quoteResponse().items, subtotal: 700000, shippingFee: 30000, total: 730000 } },
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
    expect(await screen.findByText('Địa chỉ cụ thể từ 5 đến 255 ký tự.')).toBeVisible();
    const addressLine = screen.getByLabelText('Địa chỉ cụ thể');
    fireEvent.change(addressLine, { target: { value: '12 Nguyễn Huệ 2' } });
    expect(screen.queryByText('Địa chỉ cụ thể từ 5 đến 255 ký tự.')).not.toBeInTheDocument();
    // The suppression is per edit, not permanent: a later server error must surface again.
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
    expect(await screen.findByText('Địa chỉ cụ thể từ 5 đến 255 ký tự.')).toBeVisible();
    fireEvent.change(addressLine, { target: { value: '12 Nguyễn Huệ 3' } });
    expect(screen.queryByText('Địa chỉ cụ thể từ 5 đến 255 ký tự.')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
    expect(await screen.findByText(/Đã tạo đơn hàng COD/)).toBeVisible();
    const moneyInBody = request.mock.calls.filter(([, options]) => options?.method === 'POST'
      && JSON.stringify(options?.body).includes('"subtotal"'));
    expect(moneyInBody).toHaveLength(0);
  });


  it('allows confirming a fresh changed quote after the previous quote has expired', async () => {
    const now = new Date();
    const request = vi.spyOn(client, 'request').mockResolvedValueOnce(quoteResponse({
      serverNow: now.toISOString(), expiresAt: now.toISOString(),
    }));
    renderPage();
    await screen.findByText(/Báo giá đã hết hạn/);
    request.mockResolvedValue(quoteResponse({ quoteId: 'quote-2', shippingFee: 40000, total: 740000 }));
    await userEvent.click(screen.getByRole('button', { name: 'Cập nhật báo giá' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Dùng báo giá mới' }));
    expect(await screen.findByText(/Báo giá có hiệu lực khoảng 15 phút nữa/)).toBeVisible();
    expect(screen.getByText(/740\.000/)).toBeVisible();
    expect(screen.queryByText(/Báo giá đã hết hạn/)).not.toBeInTheDocument();
  });
  it('shows the empty state with a way back to the shop and no quote action', () => {
    renderPage([]);
    expect(screen.getByRole('heading', { name: 'Giỏ hàng trống' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Lấy báo giá' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Quay lại mua hàng' })).toHaveAttribute('href', '/shop');
  });

  it('renders exactly the server response with money and expiry, never a local estimate', async () => {
    vi.spyOn(client, 'request').mockResolvedValue(quoteResponse());
    renderPage();
    expect(await screen.findByText('Áo cotton')).toBeVisible();
    expect(screen.getByText(/400\.000/)).toBeVisible();
    // The unit price and the line total of the jeans both contain 300.000.
    expect(screen.getAllByText(/300\.000/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/730\.000/)).toBeVisible();
    expect(screen.getByText(/Báo giá chưa giữ hàng/)).toBeVisible();
    expect(await screen.findByText(/Báo giá có hiệu lực khoảng/)).toBeVisible(); // set on the first countdown tick
    expect(screen.queryByText(/Tạm tính/)).not.toBeInTheDocument();
  });

  it('asks for the quote by itself on arrival, exactly once', async () => {
    let finish: (value: unknown) => void = () => undefined;
    const request = vi.spyOn(client, 'request')
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    renderPage();
    expect(await screen.findByText('Đang lấy báo giá…')).toBeVisible();
    expect(screen.queryByRole('button', { name: /báo giá/ })).not.toBeInTheDocument();
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    await act(async () => { finish(quoteResponse()); });
    expect(await screen.findByText(/730\.000/)).toBeVisible();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('never lets a late response for the old cart become the quote of the edited cart', async () => {
    let finish: (value: unknown) => void = () => undefined;
    const request = vi.spyOn(client, 'request')
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    renderPage();
    await screen.findByText('Đang lấy báo giá…');
    await userEvent.click(screen.getByRole('button', { name: 'tăng-số-lượng' }));
    await act(async () => { finish(quoteResponse()); });
    expect(await screen.findByText(/Giỏ đã thay đổi/)).toBeVisible();
    expect(screen.queryByText(/730\.000/)).not.toBeInTheDocument();
    // The shopper can fetch again; the next response is for the current cart and applies.
    vi.spyOn(client, 'request').mockResolvedValue(quoteResponse({ total: 1030000, subtotal: 1000000,
      items: [quoteResponse().items[0], { ...quoteResponse().items[1]!, quantity: 2, lineTotalVnd: 600000 }] }));
    await userEvent.click(screen.getByRole('button', { name: 'Cập nhật báo giá' }));
    expect(await screen.findByText(/1\.030\.000/)).toBeVisible();
    void request;
  });

  it('reports a malformed response as an error instead of a quote', async () => {
    vi.spyOn(client, 'request').mockResolvedValue({ hello: 'world' });
    renderPage();
    expect(await screen.findByText('Chưa đọc được báo giá. Vui lòng thử lại.')).toBeVisible();
    expect(screen.queryByText('Áo cotton')).not.toBeInTheDocument();
  });

  it('marks an expired quote and only a user action refreshes it', async () => {
    const now = serverNow();
    vi.spyOn(client, 'request').mockResolvedValue(quoteResponse({
      serverNow: now.toISOString(), expiresAt: now.toISOString() }));
    renderPage();
    expect(await screen.findByText(/Báo giá đã hết hạn/, {}, { timeout: 4000 })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Cập nhật báo giá' })).toBeEnabled();
    expect(screen.queryByText(/Báo giá chưa giữ hàng/)).not.toBeInTheDocument();
    // The form stays so a half-typed address survives; only placing the order waits for a fresh quote.
    expect(screen.getByLabelText('Họ tên')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Đặt hàng COD' })).toBeDisabled();
  });

  it('shows the changed price or fee only after an explicit confirmation', async () => {
    const request = vi.spyOn(client, 'request').mockResolvedValue(quoteResponse());
    renderPage();
    expect(await screen.findByText(/730\.000/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'tăng-số-lượng' }));
    expect(await screen.findByText(/Giỏ đã thay đổi/)).toBeVisible();
    request.mockResolvedValue(quoteResponse({ subtotal: 1000000, total: 1030000,
      items: [quoteResponse().items[0], { ...quoteResponse().items[1]!, quantity: 2, lineTotalVnd: 600000 }] }));
    await userEvent.click(screen.getByRole('button', { name: 'Cập nhật báo giá' }));
    expect(await screen.findByText('Dùng báo giá mới')).toBeVisible();
    expect(screen.getByText(/1\.030\.000/)).toBeVisible();
    expect(screen.getByText(/730\.000/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Dùng báo giá mới' }));
    expect(await screen.findByText(/1\.030\.000/)).toBeVisible();
    expect(screen.queryByText('Dùng báo giá mới')).not.toBeInTheDocument();
  });

  it('keeps the cart when the quote request fails and never stores the quote', async () => {
    const request = vi.spyOn(client, 'request')
      .mockRejectedValueOnce(new client.ApiError('NETWORK_ERROR', 'Không thể kết nối. Vui lòng kiểm tra mạng và thử lại.', 0))
      .mockResolvedValue(quoteResponse());
    renderPage();
    expect(await screen.findByText('Không thể kết nối. Vui lòng kiểm tra mạng và thử lại.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText(/730\.000/)).toBeVisible();
    expect(request).toHaveBeenCalledTimes(2);
    const stored = JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY)!);
    expect(Object.keys(stored)).toEqual(['schemaVersion', 'items']);
    expect(window.localStorage.getItem('checkout-quote')).toBeNull();
  });

  it('keeps a fresh form clean, then reveals every missing field on submit without calling the API', async () => {
    const request = vi.spyOn(client, 'request').mockResolvedValue(quoteResponse());
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Thông tin nhận hàng' })).toBeVisible();
    expect(screen.queryByText('Họ tên từ 2 đến 120 ký tự.')).not.toBeInTheDocument();
    expect(screen.queryByText(/Thông tin nhận hàng chưa hợp lệ/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Họ tên')).not.toHaveAttribute('aria-invalid', 'true');
    const submit = screen.getByRole('button', { name: 'Đặt hàng COD' });
    expect(submit).toBeEnabled(); // the button exists to reveal mistakes, not only to submit
    await userEvent.click(submit);
    expect(screen.getByText('Họ tên từ 2 đến 120 ký tự.')).toBeVisible();
    expect(screen.getByText('Chọn tỉnh/thành từ danh sách.')).toBeVisible();
    expect(screen.getByText('Chọn phường/xã/đặc khu từ danh sách.')).toBeVisible();
    expect(screen.getByText(/Thông tin nhận hàng chưa hợp lệ/)).toBeVisible();
    expect(screen.getByLabelText('Họ tên')).toHaveFocus();
    expect(request.mock.calls.filter(([path, options]) => path === '/orders' && options?.method === 'POST')).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Họ tên'), { target: { value: 'Nguyễn Thử' } });
    expect(screen.queryByText('Họ tên từ 2 đến 120 ký tự.')).not.toBeInTheDocument();
  });

  it('keeps unselected province search text when returning from cart edits and blocks an old address', async () => {
    const request = await acceptQuoteAndFillForm([quoteResponse()]);
    const province = await fillProvince('Hà Nội');
    fireEvent.change(province, { target: { value: 'xyz' } });
    await userEvent.click(screen.getByRole('button', { name: 'đi-shop' }));
    await userEvent.click(screen.getByRole('button', { name: 'về-checkout' }));
    expect(await screen.findByRole('combobox', { name: 'Tỉnh/thành' })).toHaveValue('xyz');
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
    expect(screen.getByText('Chọn tỉnh/thành từ danh sách.')).toBeVisible();
    expect(request.mock.calls.filter(([path, options]) => path === '/orders' && options?.method === 'POST')).toHaveLength(0);
  });

  it('does not resurrect an edited server error when returning from cart edits', async () => {
    const failure = new client.ApiError('VALIDATION_ERROR', 'Thông tin chưa hợp lệ.', 400,
      [{ field: 'address.addressLine', message: 'Địa chỉ bị từ chối ở lần gửi trước.' }]);
    const request = await acceptQuoteAndFillForm([quoteResponse(), failure, quoteResponse()]);
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
    expect(await screen.findByText('Địa chỉ bị từ chối ở lần gửi trước.')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Địa chỉ cụ thể'), { target: { value: '99 Đường mới' } });
    expect(screen.queryByText('Địa chỉ bị từ chối ở lần gửi trước.')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'đi-shop' }));
    await userEvent.click(screen.getByRole('button', { name: 'về-checkout' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cập nhật báo giá' }));
    expect(await screen.findByLabelText('Địa chỉ cụ thể')).toHaveValue('99 Đường mới');
    expect(screen.queryByText('Địa chỉ bị từ chối ở lần gửi trước.')).not.toBeInTheDocument();
    expect(request.mock.calls.filter(([path, options]) => path === '/orders' && options?.method === 'POST')).toHaveLength(1);
  });

  it('does not resurrect an edited ward server error when returning from cart edits after editing ward search text', async () => {
    const failure = new client.ApiError('VALIDATION_ERROR', 'Thông tin chưa hợp lệ.', 400,
      [{ field: 'address.ward', message: 'Phường/xã bị từ chối ở lần gửi trước.' }]);
    const request = await acceptQuoteAndFillForm([quoteResponse(), failure, quoteResponse()]);
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
    expect(await screen.findByText('Phường/xã bị từ chối ở lần gửi trước.')).toBeVisible();
    const ward = screen.getByRole('combobox', { name: 'Phường/xã/đặc khu' });
    fireEvent.change(ward, { target: { value: 'Bến' } });
    expect(screen.queryByText('Phường/xã bị từ chối ở lần gửi trước.')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'đi-shop' }));
    await userEvent.click(screen.getByRole('button', { name: 'về-checkout' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cập nhật báo giá' }));
    expect(await screen.findByRole('combobox', { name: 'Phường/xã/đặc khu' })).toHaveValue('Bến');
    expect(screen.queryByText('Phường/xã bị từ chối ở lần gửi trước.')).not.toBeInTheDocument();
    expect(request.mock.calls.filter(([path, options]) => path === '/orders' && options?.method === 'POST')).toHaveLength(1);
  });

  it('never sends a stale province or ward when the search text is not selected', async () => {
    const request = await acceptQuoteAndFillForm([
      quoteResponse(),
      { order: { code: 'CD23456789AB', status: 'PENDING', method: 'COD', currency: 'VND',
        items: quoteResponse().items, subtotal: 700000, shippingFee: 30000, total: 730000 } },
    ]);
    const combobox = await fillProvince('Hà Nội');
    await fillWard('Phường Hoàn Kiếm');
    fireEvent.change(combobox, { target: { value: 'xyz' } }); // no longer the picked province
    fireEvent.submit(screen.getByRole('form', { name: 'Thông tin nhận hàng' }));
    expect(screen.getByText('Chọn tỉnh/thành từ danh sách.')).toBeVisible();
    expect(combobox).toHaveFocus();
    const postsBefore = request.mock.calls.filter(([path, options]) =>
      path === '/orders' && options?.method === 'POST');
    expect(postsBefore).toHaveLength(0);
    // Picking Cần Thơ drops the old ward; its new selected value is the one sent.
    await fillProvince('Cần Thơ');
    const ward = screen.getByRole('combobox', { name: 'Phường/xã/đặc khu' });
    expect(ward).toHaveValue('');
    await fillWard('Phường Ninh Kiều');
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
    expect(await screen.findByText(/Đã tạo đơn hàng COD/)).toBeVisible();
    const post = request.mock.calls.find(([path, options]) => path === '/orders' && options?.method === 'POST');
    expect(post?.[1]?.body).toMatchObject({
      address: { province: 'Cần Thơ', ward: 'Phường Ninh Kiều' },
    });
  });

  it('keeps unselected ward search text when returning from cart edits and blocks an old address', async () => {
    const request = await acceptQuoteAndFillForm([quoteResponse()]);
    await fillProvince('Hà Nội');
    await fillWard('Phường Hoàn Kiếm');
    const ward = screen.getByRole('combobox', { name: 'Phường/xã/đặc khu' });
    fireEvent.change(ward, { target: { value: 'xyz' } });
    await userEvent.click(screen.getByRole('button', { name: 'đi-shop' }));
    await userEvent.click(screen.getByRole('button', { name: 'về-checkout' }));
    expect(await screen.findByRole('combobox', { name: 'Phường/xã/đặc khu' })).toHaveValue('xyz');
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng COD' }));
    expect(screen.getByText('Chọn phường/xã/đặc khu từ danh sách.')).toBeVisible();
    expect(request.mock.calls.filter(([path, options]) => path === '/orders' && options?.method === 'POST')).toHaveLength(0);
  });

  it('allows selecting BANK_TRANSFER when available, re-quotes, and renders VietQrCard on confirmation', async () => {
    vi.spyOn(checkoutApi, 'publicSettings').mockResolvedValue({
      shippingFeeVnd: 30000,
      bankDeadlineMinutes: 120,
      bankTransferAvailable: true,
    });
    const request = vi.spyOn(client, 'request')
      .mockResolvedValueOnce(quoteResponse({ quoteId: 'quote-cod', method: 'COD' }))
      .mockResolvedValueOnce(quoteResponse({ quoteId: 'quote-bank', method: 'BANK_TRANSFER' }))
      .mockResolvedValueOnce({
        order: {
          code: 'BANK12345678',
          status: 'PENDING',
          method: 'BANK_TRANSFER',
          currency: 'VND',
          items: quoteResponse().items,
          subtotal: 700000,
          shippingFee: 30000,
          total: 730000,
          vietQr: {
            payload: '000201...',
            svgDataUrl: 'data:image/svg+xml;utf8,<svg></svg>',
            bankName: 'Vietcombank',
            bankBin: '970436',
            bankAccountNumber: '0123456789',
            bankAccountName: 'SHOP ADECY',
            amountVnd: 730000,
            content: 'ADECY BANK12345678',
            deadlineAt: '2026-12-20T12:00:00.000Z',
          },
        },
        lookupToken: 'token123456789012345678901234567',
      });

    renderPage();
    expect(await screen.findByText('Chuyển khoản ngân hàng (VietQR)')).toBeVisible();

    await userEvent.click(screen.getByRole('radio', { name: 'Chuyển khoản ngân hàng (VietQR)' }));
    await waitFor(() => {
      expect(request).toHaveBeenCalledWith('/checkout/quote', expect.objectContaining({
        method: 'POST',
        body: expect.objectContaining({ method: 'BANK_TRANSFER' }),
      }));
    });

    await userEvent.type(screen.getByLabelText('Họ tên'), 'Nguyễn Văn A');
    await userEvent.type(screen.getByLabelText('Số điện thoại'), '0901234567');
    await fillProvince('Hà Nội');
    await fillWard('Phường Hoàn Kiếm');
    await userEvent.type(screen.getByLabelText('Địa chỉ cụ thể'), '12 Hàng Trống');

    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng & lấy mã VietQR' }));
    expect(await screen.findByAltText('Mã VietQR chuyển khoản')).toBeVisible();
    expect(screen.getByText('0123456789')).toBeVisible();
    expect(screen.getByText('ADECY BANK12345678')).toBeVisible();
  });
});
