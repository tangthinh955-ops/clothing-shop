import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, type Mock } from 'vitest';
import { ApiError } from '../../../../shared/api/client';
import { adminPalette } from '../../../../theme/adminTheme';
import type { AdjustmentInput, AdjustmentResult, InventoryItem } from '../api/inventory.api';
import { AdjustmentDialog } from './AdjustmentDialog';

const stock: InventoryItem = {
  variantId: 'variant-one', sku: 'AO-M-DEN', size: 'M', color: 'đen',
  productName: 'Áo cotton', onHand: 12, reserved: 2, available: 10, version: 3,
};
const unreservedStock: InventoryItem = { ...stock, reserved: 0, available: 12 };
const updated: AdjustmentResult = { variantId: 'variant-one', onHand: 17, reserved: 2, available: 15, version: 4 };

type SaveFn = (input: AdjustmentInput, idempotencyKey: string) => Promise<AdjustmentResult>;
type SaveMock = Mock<SaveFn>;

const idleSave = vi.fn<SaveFn>(() => Promise.resolve(updated));
const quickStepLabels = ['-10', '-5', '+5', '+10', 'Về 0'] as const;
const reasonPresets = [
  'Nhập hàng mới', 'Kiểm kho thực tế', 'Hàng lỗi / hỏng', 'Bán trực tiếp / Instagram', 'Nhận lại hàng đổi/trả',
] as const;

function renderDialog(
  save: SaveMock = idleSave,
  reload: () => void = vi.fn((): void => undefined),
  close: () => void = vi.fn((): void => undefined),
  item: InventoryItem = stock,
) {
  render(<AdjustmentDialog stock={item} onSave={save} onReload={reload} onClose={close} />);
  return { save, reload, close };
}

function getStockInput() {
  return screen.getByLabelText('Tồn thực có mới');
}

function getReasonInput() {
  return screen.getByLabelText('Lý do điều chỉnh');
}

function getQuickButton(name: (typeof quickStepLabels)[number]) {
  return within(screen.getByRole('group', { name: 'Điều chỉnh nhanh' })).getByRole('button', { name });
}

function getReasonChip(name: (typeof reasonPresets)[number]) {
  return within(screen.getByRole('group', { name: 'Chọn nhanh lý do' })).getByRole('button', { name });
}

function expectAllEditingControlsDisabled() {
  expect(screen.getByRole('button', { name: 'Giảm 1' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Tăng 1' })).toBeDisabled();
  expect(getStockInput()).toBeDisabled();
  expect(getReasonInput()).toBeDisabled();
  for (const label of quickStepLabels) expect(getQuickButton(label)).toBeDisabled();
  for (const preset of reasonPresets) expect(getReasonChip(preset)).toBeDisabled();
}

async function replaceStockAndSubmit(target: string, reason: string) {
  const input = getStockInput();
  await userEvent.clear(input);
  if (target) await userEvent.type(input, target);
  if (reason) await userEvent.type(getReasonInput(), reason);
  await userEvent.click(screen.getByRole('button', { name: 'Lưu điều chỉnh' }));
}

describe('inventory adjustment dialog', () => {
  it('shows compact summary card, initial onHand value, stepper controls, reason chips and neutral banner', () => {
    renderDialog();
    expect(screen.getByRole('dialog', { name: 'Điều chỉnh AO-M-DEN' })).toBeVisible();
    expect(screen.getByText('Áo cotton', { exact: true })).toBeVisible();
    expect(screen.getByText('M · đen', { exact: true })).toBeVisible();
    expect(screen.getByText('Tồn thực có', { exact: true })).toBeVisible();
    expect(screen.getByText('12', { exact: true })).toBeVisible();
    expect(screen.getByText('Đang giữ', { exact: true })).toBeVisible();
    expect(screen.getByText('2', { exact: true })).toBeVisible();
    expect(screen.getByText('Còn bán', { exact: true })).toBeVisible();
    expect(screen.getByText('10', { exact: true })).toBeVisible();

    expect(getStockInput()).toHaveValue('12');
    expect(screen.getByText('Tối thiểu bằng lượng đang giữ (2).')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Giảm 1' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Tăng 1' })).toBeEnabled();
    expect(getQuickButton('Về 0')).toBeDisabled();

    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent('Chưa thay đổi so với tồn hiện tại (12).');
    expect(banner).toHaveStyle({ color: adminPalette.inkMuted, backgroundColor: adminPalette.surfaceMuted });

    for (const preset of reasonPresets) {
      expect(getReasonChip(preset)).toHaveAttribute('aria-pressed', 'false');
    }
    expect(getReasonInput()).toBeVisible();
  });

  it('steps stock with +/− buttons and clamps decrement at reserved', async () => {
    renderDialog(idleSave, vi.fn(), vi.fn(), { ...stock, onHand: 3, reserved: 2, available: 1 });
    expect(getStockInput()).toHaveValue('3');

    await userEvent.click(screen.getByRole('button', { name: 'Tăng 1' }));
    expect(getStockInput()).toHaveValue('4');
    const increaseBanner = screen.getByRole('status');
    expect(increaseBanner).toHaveTextContent('Tăng +1 · Tồn thực có: 3 → 4 · Còn bán: 2');
    expect(increaseBanner).toHaveStyle({ color: adminPalette.success, backgroundColor: adminPalette.successSoft });

    await userEvent.click(screen.getByRole('button', { name: 'Giảm 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Giảm 1' }));
    expect(getStockInput()).toHaveValue('2');
    const decreaseBanner = screen.getByRole('status');
    expect(decreaseBanner).toHaveTextContent('Giảm 1 · Tồn thực có: 3 → 2 · Còn bán: 0');
    expect(decreaseBanner).toHaveStyle({ color: adminPalette.warning, backgroundColor: adminPalette.warningSoft });

    expect(screen.getByRole('button', { name: 'Giảm 1' })).toBeDisabled();
    expect(getQuickButton('-5')).toBeDisabled();
    expect(getQuickButton('-10')).toBeDisabled();
  });

  it('supports quick buttons (-10, -5, +5, +10), clamping at reserved and MAX_STOCK', async () => {
    renderDialog();
    await userEvent.click(getQuickButton('+5'));
    expect(getStockInput()).toHaveValue('17');
    expect(screen.getByRole('status')).toHaveTextContent('Tăng +5 · Tồn thực có: 12 → 17 · Còn bán: 15');

    await userEvent.click(getQuickButton('+10'));
    expect(getStockInput()).toHaveValue('27');

    await userEvent.click(getQuickButton('-5'));
    expect(getStockInput()).toHaveValue('22');

    await userEvent.click(getQuickButton('-10'));
    await userEvent.click(getQuickButton('-10'));
    expect(getStockInput()).toHaveValue('2');
    expect(screen.getByRole('button', { name: 'Giảm 1' })).toBeDisabled();
    expect(getQuickButton('-10')).toBeDisabled();

    await userEvent.clear(getStockInput());
    await userEvent.type(getStockInput(), '999995');
    await userEvent.click(getQuickButton('+10'));
    expect(getStockInput()).toHaveValue('1000000');
    expect(screen.getByRole('button', { name: 'Tăng 1' })).toBeDisabled();
    expect(getQuickButton('+5')).toBeDisabled();
    expect(getQuickButton('+10')).toBeDisabled();
  });

  it('enables Về 0 only when reserved is 0 and disables it once target reaches 0', async () => {
    renderDialog(idleSave, vi.fn(), vi.fn(), unreservedStock);
    expect(screen.getByText('Nhập số tồn thực tế mới (0–1.000.000).')).toBeVisible();
    const zeroBtn = getQuickButton('Về 0');
    expect(zeroBtn).toBeEnabled();

    await userEvent.click(zeroBtn);
    expect(getStockInput()).toHaveValue('0');
    expect(zeroBtn).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Giảm 1' })).toBeDisabled();
    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent('Giảm 12 · Tồn thực có: 12 → 0 · Còn bán: 0');
    expect(banner).toHaveStyle({ color: adminPalette.warning, backgroundColor: adminPalette.warningSoft });
  });

  it('sends frozen row version, computed positive delta and valid idempotency key for direct stock input', async () => {
    const save: SaveMock = vi.fn<SaveFn>(() => Promise.resolve(updated));
    const mocks = renderDialog(save);
    await replaceStockAndSubmit('17', 'Nhập hàng thử');
    expect(mocks.save).toHaveBeenCalledTimes(1);
    const [input, key] = mocks.save.mock.calls[0]!; // TS: non-null since call count asserted above
    expect(input).toEqual({ variantId: 'variant-one', delta: 5, reason: 'Nhập hàng thử', expectedVersion: 3 });
    expect(key).toMatch(/^[A-Za-z0-9_-]{16,120}$/);
  });

  it.each([
    { target: '0', expectedDelta: -12 },
    { target: '1', expectedDelta: -11 },
  ])('warns in error banner for below-reserved target=$target without blocking submit', async ({ target, expectedDelta }) => {
    const save: SaveMock = vi.fn<SaveFn>(() => Promise.resolve({
      variantId: 'variant-one', onHand: Number(target), reserved: 2, available: Number(target) - 2, version: 4,
    }));
    renderDialog(save);
    await userEvent.clear(getStockInput());
    await userEvent.type(getStockInput(), target);

    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent(
      `Giảm ${Math.abs(expectedDelta)} · Tồn thực có: 12 → ${target} · Lưu ý: nhỏ hơn lượng đang giữ (2), máy chủ sẽ từ chối.`,
    );
    expect(banner).toHaveStyle({ color: adminPalette.error, backgroundColor: adminPalette.errorSoft });

    await userEvent.type(getReasonInput(), 'Kiểm kho thực tế');
    await userEvent.click(screen.getByRole('button', { name: 'Lưu điều chỉnh' }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![0]).toEqual({
      variantId: 'variant-one', delta: expectedDelta, reason: 'Kiểm kho thực tế', expectedVersion: 3,
    });
  });

  it('fills reason via 1-tap reason chips, allows editing afterwards and clears stale reason errors', async () => {
    const save: SaveMock = vi.fn<SaveFn>(() => Promise.resolve(updated));
    renderDialog(save);
    await userEvent.click(getQuickButton('+5'));
    await userEvent.click(screen.getByRole('button', { name: 'Lưu điều chỉnh' }));
    expect(save).not.toHaveBeenCalled();
    expect(getReasonInput()).toHaveAttribute('aria-invalid', 'true');

    await userEvent.click(getReasonChip('Nhập hàng mới'));
    expect(getReasonInput()).toHaveValue('Nhập hàng mới');
    expect(getReasonInput()).not.toHaveAttribute('aria-invalid', 'true');
    expect(getReasonChip('Nhập hàng mới')).toHaveAttribute('aria-pressed', 'true');
    expect(getReasonChip('Kiểm kho thực tế')).toHaveAttribute('aria-pressed', 'false');

    await userEvent.type(getReasonInput(), ' đợt 2');
    expect(getReasonInput()).toHaveValue('Nhập hàng mới đợt 2');
    expect(getReasonChip('Nhập hàng mới')).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(screen.getByRole('button', { name: 'Lưu điều chỉnh' }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![0]).toEqual({
      variantId: 'variant-one', delta: 5, reason: 'Nhập hàng mới đợt 2', expectedVersion: 3,
    });
  });

  it.each([
    { target: '', reason: '', errorText: 'Nhập số nguyên không âm, ví dụ 0 hoặc 20.' },
    { target: '', reason: 'Lý do hợp lệ', errorText: 'Nhập số nguyên không âm, ví dụ 0 hoặc 20.' },
    { target: '12', reason: 'Lý do hợp lệ', errorText: 'Tồn mới phải khác tồn thực có hiện tại.' },
    { target: '-3', reason: 'Lý do hợp lệ', errorText: 'Nhập số nguyên không âm, ví dụ 0 hoặc 20.' },
    { target: '1.5', reason: 'Lý do hợp lệ', errorText: 'Nhập số nguyên không âm, ví dụ 0 hoặc 20.' },
    { target: 'abc', reason: 'Lý do hợp lệ', errorText: 'Nhập số nguyên không âm, ví dụ 0 hoặc 20.' },
    { target: '1000001', reason: 'Lý do hợp lệ', errorText: 'Tồn thực có tối đa 1.000.000.' },
    { target: '17', reason: 'nh', errorText: 'Lý do cần ít nhất 3 ký tự.' },
  ])('blocks invalid submission target=$target reason=$reason and keeps controls editable', async ({ target, reason, errorText }) => {
    const save: SaveMock = vi.fn<SaveFn>((input: AdjustmentInput) => Promise.reject(new Error(`Should not call API: ${input.delta}`)));
    renderDialog(save);
    await replaceStockAndSubmit(target, reason);
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText(errorText)).toBeVisible();
    expect(getStockInput()).toBeEnabled();
    expect(getReasonInput()).toBeEnabled();
  });

  it('clears stale field errors when editing input or clicking quick adjustment/reason controls', async () => {
    const save: SaveMock = vi.fn<SaveFn>(() => Promise.resolve(updated));
    renderDialog(save);
    await replaceStockAndSubmit('12', 'ab');
    expect(getStockInput()).toHaveAttribute('aria-invalid', 'true');
    expect(getReasonInput()).toHaveAttribute('aria-invalid', 'true');

    await userEvent.click(getQuickButton('+5'));
    expect(getStockInput()).not.toHaveAttribute('aria-invalid', 'true');
    expect(getReasonInput()).toHaveAttribute('aria-invalid', 'true');

    await userEvent.type(getReasonInput(), 'cdef');
    expect(getReasonInput()).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('locks all controls while saving and after save, showing saved message and new availability', async () => {
    let finish: (value: AdjustmentResult) => void = () => { throw new Error('Save not requested'); };
    const save: SaveMock = vi.fn<SaveFn>(() => new Promise<AdjustmentResult>((resolve) => { finish = resolve; }));
    renderDialog(save);
    await replaceStockAndSubmit('17', 'Nhập hàng thử');

    expectAllEditingControlsDisabled();
    expect(screen.getByRole('button', { name: 'Lưu điều chỉnh' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Hủy' })).toBeDisabled();

    await act(async () => finish(updated));
    expect(await screen.findByText('Đã lưu điều chỉnh tồn kho.')).toBeVisible();
    expect(screen.getByText('Khả dụng: 15', { exact: true })).toHaveAttribute('role', 'status');
    expectAllEditingControlsDisabled();
  });

  it('closes a saved dialog without reloading the list', async () => {
    const mocks = renderDialog();
    await replaceStockAndSubmit('17', 'Nhập hàng thử');
    await userEvent.click(await screen.findByRole('button', { name: 'Đóng' }));
    expect(mocks.close).toHaveBeenCalledTimes(1);
    expect(mocks.reload).not.toHaveBeenCalled();
  });

  it('locks all controls on network failure down to resend or close-and-refresh only', async () => {
    const save: SaveMock = vi.fn<SaveFn>(() => Promise.reject(
      new ApiError('NETWORK_ERROR', 'Không thể kết nối. Vui lòng kiểm tra mạng và thử lại.', 0),
    ));
    const mocks = renderDialog(save);
    await replaceStockAndSubmit('17', 'Nhập hàng thử');
    expect(await screen.findByRole('alert')).toHaveTextContent('Không thể kết nối. Vui lòng kiểm tra mạng và thử lại.');
    expectAllEditingControlsDisabled();
    expect(await screen.findByRole('button', { name: 'Gửi lại' })).toBeVisible();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Đóng và tải lại tồn' })).toBeVisible());
    expect(screen.queryByRole('button', { name: 'Hủy' })).not.toBeInTheDocument();
    expect(mocks.close).not.toHaveBeenCalled();
  });

  it('resends the identical key and body after a lost response', async () => {
    const save: SaveMock = vi.fn<SaveFn>(() => Promise.reject(new Error('Unexpected call')))
      .mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Không thể kết nối.', 0))
      .mockResolvedValueOnce(updated);
    const mocks = renderDialog(save);
    await replaceStockAndSubmit('17', 'Nhập hàng thử');
    await userEvent.click(await screen.findByRole('button', { name: 'Gửi lại' }));
    await screen.findByText('Khả dụng: 15', { exact: true });
    expect(mocks.save).toHaveBeenCalledTimes(2);
    const first = mocks.save.mock.calls[0]!; // asserted call count above
    const second = mocks.save.mock.calls[1]!;
    expect(second[0]).toEqual(first[0]);
    expect(second[1]).toBe(first[1]);
  });

  it.each([
    new ApiError('CONFLICT', 'Kho đã thay đổi. Hãy tải lại tồn trước khi điều chỉnh.', 409),
    new ApiError('CONFLICT', 'Tồn kho không được âm, nhỏ hơn lượng đang giữ hoặc vượt 1.000.000.', 409),
  ])('a conflict locks all controls and shows the server message with reload only, never a resend', async (error) => {
    const save: SaveMock = vi.fn<SaveFn>(() => Promise.reject(error));
    const mocks = renderDialog(save);
    await replaceStockAndSubmit('17', 'Nhập hàng thử');
    expect(await screen.findByRole('alert')).toHaveTextContent(error.message);
    expectAllEditingControlsDisabled();
    expect(screen.queryByRole('button', { name: 'Gửi lại' })).not.toBeInTheDocument();
    const reloadButton = screen.getByRole('button', { name: 'Đóng và tải lại tồn' });
    expect(reloadButton).toBeVisible();
    await userEvent.click(reloadButton);
    expect(mocks.reload).toHaveBeenCalledTimes(1);
    expect(mocks.close).not.toHaveBeenCalled();
  });

  it('treats an unexpected server failure as unconfirmed and locked', async () => {
    const save: SaveMock = vi.fn<SaveFn>(() => Promise.reject(
      new ApiError('SERVICE_UNAVAILABLE', 'Dịch vụ chưa sẵn sàng. Vui lòng thử lại sau ít phút.', 503),
    ));
    renderDialog(save);
    await replaceStockAndSubmit('17', 'Nhập hàng thử');
    expect(await screen.findByRole('alert')).toHaveTextContent('Dịch vụ chưa sẵn sàng.');
    expectAllEditingControlsDisabled();
    expect(screen.getByRole('button', { name: 'Gửi lại' })).toBeVisible();
  });

  it.each([
    new ApiError('NETWORK_ERROR', 'Không thể kết nối.', 0),
    new ApiError('CONFLICT', 'Kho đã thay đổi. Hãy tải lại tồn trước khi điều chỉnh.', 409),
  ])('Escape after an unconfirmed or conflicting save reloads stock instead of closing silently', async (error) => {
    const save: SaveMock = vi.fn<SaveFn>(() => Promise.reject(error));
    const mocks = renderDialog(save);
    await replaceStockAndSubmit('17', 'Nhập hàng thử');
    await screen.findByRole('alert');
    // In the browser MUI keeps focus inside the dialog; jsdom loses it when fields disable, so focus a control first.
    screen.getByRole('button', { name: 'Đóng và tải lại tồn' }).focus();
    await userEvent.keyboard('{Escape}');
    expect(mocks.reload).toHaveBeenCalledTimes(1);
    expect(mocks.close).not.toHaveBeenCalled();
  });

  it('cancelling an idle submission closes without reload and places Hủy before Lưu điều chỉnh', async () => {
    const mocks = renderDialog();
    const cancelBtn = screen.getByRole('button', { name: 'Hủy' });
    const submitBtn = screen.getByRole('button', { name: 'Lưu điều chỉnh' });
    expect(cancelBtn.compareDocumentPosition(submitBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(cancelBtn);
    expect(mocks.close).toHaveBeenCalledTimes(1);
    expect(mocks.reload).not.toHaveBeenCalled();
  });
});
