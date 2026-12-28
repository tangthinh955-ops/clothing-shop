import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../shared/api/client';
import type { Category } from '../../categories/api/categories.api';
import type { Product, ProductUpdateInput } from '../api/products.api';
import { ProductEditForm } from './ProductEditForm';

const category: Category = { id: 'category-test', name: 'Áo', slug: 'ao', active: true, version: 1 };
const product: Product = {
  id: 'product-test',
  name: 'Áo cotton',
  slug: 'ao-cotton',
  description: '',
  categoryId: category.id,
  category: { id: category.id, name: 'Áo', slug: 'ao' },
  priceFrom: 250000,
  status: 'DRAFT',
  version: 3,
  images: [],
  variants: [
    { id: 'variant-m', sku: 'COTTON-M', size: 'M', color: 'đen', price: 250000, active: true, available: 0 },
    { id: 'variant-l', sku: 'COTTON-L', size: 'L', color: 'đen', price: 260000, active: false, available: 0 },
  ],
};

function renderForm(
  onSubmit = vi.fn<(input: ProductUpdateInput) => Promise<void>>().mockResolvedValue(undefined),
  customProduct: Product = product,
  onDirtyChange?: (dirty: boolean) => void,
) {
  render(
    <MemoryRouter>
      <ProductEditForm
        product={customProduct}
        categories={[category]}
        onSubmit={onSubmit}
        {...(onDirtyChange ? { onDirtyChange } : {})}
      />
    </MemoryRouter>,
  );
  return onSubmit;
}

function submitted(onSubmit: ReturnType<typeof renderForm>) {
  expect(onSubmit).toHaveBeenCalledTimes(1);
  const input = onSubmit.mock.calls[0]?.[0];
  if (!input) throw new Error('Missing submit input');
  return input;
}

describe('edit variants of a draft product (color groups + unified price)', () => {
  it('shows legacy price sync notice, keeps saved ids when toggling sizes off/on, and syncs all variants to one price', async () => {
    const onDirtyChange = vi.fn();
    const onSubmit = renderForm(undefined, product, onDirtyChange);

    expect(screen.getByLabelText('Giá bán (VND)')).toHaveValue('250000');
    expect(
      screen.getByText(
        'Sản phẩm này đang có biến thể lệch giá từ dữ liệu cũ. Khi bấm Lưu thay đổi, toàn bộ màu và size sẽ được đồng bộ về mức giá chung ở trên.',
      ),
    ).toBeVisible();
    // Opening the form with legacy mixed prices does not mark it dirty before the admin edits anything.
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole('button', { name: /Xóa màu/ })).not.toBeInTheDocument();

    const sizeGroup = screen.getByRole('group', { name: 'Chọn size cho màu 1' });
    expect(within(sizeGroup).getByRole('button', { name: 'M' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(sizeGroup).getByRole('button', { name: 'L (đang tắt)' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Size đang tạm tắt bán: L (bấm lại để bật bán).')).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Xem / sửa mã SKU (2 size)' }));
    expect(screen.getByLabelText('SKU đen - M')).toHaveValue('COTTON-M');
    expect(screen.getByLabelText('SKU đen - L')).toHaveValue('COTTON-L');

    fireEvent.change(screen.getByLabelText('SKU đen - M'), { target: { value: 'COTTON-M-DEN' } });
    fireEvent.change(screen.getByLabelText('Màu 1'), { target: { value: 'trắng' } });
    fireEvent.change(screen.getByLabelText('Giá bán (VND)'), { target: { value: '199000' } });

    await userEvent.click(within(sizeGroup).getByRole('button', { name: 'M' }));
    expect(within(sizeGroup).getByRole('button', { name: 'M (đang tắt)' })).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(within(sizeGroup).getByRole('button', { name: 'L (đang tắt)' }));
    expect(within(sizeGroup).getByRole('button', { name: 'L' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Size đang tạm tắt bán: M (bấm lại để bật bán).')).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    expect(submitted(onSubmit)).toEqual({
      name: 'Áo cotton',
      slug: 'ao-cotton',
      description: '',
      categoryId: category.id,
      expectedVersion: 3,
      variants: [
        { id: 'variant-m', sku: 'COTTON-M-DEN', size: 'M', color: 'trắng', price: 199000, active: false },
        { id: 'variant-l', sku: 'COTTON-L', size: 'L', color: 'trắng', price: 199000, active: true },
      ],
    });
  });

  it('hides the legacy price notice when all variants already share the same price', () => {
    const uniformProduct: Product = {
      ...product,
      variants: product.variants.map((variant) => ({ ...variant, price: 250000 })),
    };
    renderForm(undefined, uniformProduct);
    expect(screen.queryByText(/biến thể lệch giá từ dữ liệu cũ/)).not.toBeInTheDocument();
  });

  it('adds unsaved sizes and color groups without ids, and removes unsaved sizes/groups cleanly', async () => {
    const onSubmit = renderForm();
    const group1Sizes = screen.getByRole('group', { name: 'Chọn size cho màu 1' });

    await userEvent.click(within(group1Sizes).getByRole('button', { name: 'XL' }));
    expect(within(group1Sizes).getByRole('button', { name: 'XL' })).toHaveAttribute('aria-pressed', 'true');

    // New color group copies only active sizes of group 1 (M, XL), skipping inactive L.
    await userEvent.click(screen.getByRole('button', { name: 'Thêm màu khác' }));
    const group2 = screen.getByRole('region', { name: 'Nhóm màu 2' });
    const group2Sizes = within(group2).getByRole('group', { name: 'Chọn size cho màu 2' });
    expect(within(group2Sizes).getByRole('button', { name: 'M' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(group2Sizes).getByRole('button', { name: 'XL' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(group2Sizes).getByRole('button', { name: 'L' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.change(within(group2).getByLabelText('Màu 2'), { target: { value: 'Be' } });
    // Turning off an unsaved size removes it instead of leaving it inactive.
    await userEvent.click(within(group2Sizes).getByRole('button', { name: 'XL' }));
    expect(within(group2).queryByText(/Size đang tạm tắt bán/)).not.toBeInTheDocument();

    // Add a third unsaved color group and delete it before saving.
    await userEvent.click(screen.getByRole('button', { name: 'Thêm màu khác' }));
    await userEvent.click(screen.getByRole('button', { name: 'Xóa màu 3' }));
    expect(screen.queryByRole('region', { name: 'Nhóm màu 3' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    const variants = submitted(onSubmit).variants;
    expect(variants).toEqual([
      { id: 'variant-m', sku: 'COTTON-M', size: 'M', color: 'đen', price: 250000, active: true },
      { id: 'variant-l', sku: 'COTTON-L', size: 'L', color: 'đen', price: 250000, active: false },
      { sku: 'AO-COTTON-DEN-XL', size: 'XL', color: 'đen', price: 250000, active: true },
      { sku: 'AO-COTTON-BE-M', size: 'M', color: 'Be', price: 250000, active: true },
    ]);
    expect(variants[2]).not.toHaveProperty('id');
    expect(variants[3]).not.toHaveProperty('id');
  });

  it('validates unified price, duplicate color, missing size, and duplicate SKU (auto-opening SKU panel) without sending', async () => {
    const onSubmit = renderForm();
    fireEvent.change(screen.getByLabelText('Giá bán (VND)'), { target: { value: '0' } });

    // Group 2: duplicate color + duplicate SKU, then collapse SKU panel to verify auto-expand on error.
    await userEvent.click(screen.getByRole('button', { name: 'Thêm màu khác' }));
    const group2 = screen.getByRole('region', { name: 'Nhóm màu 2' });
    fireEvent.change(within(group2).getByLabelText('Màu 2'), { target: { value: 'Đen' } });
    await userEvent.click(within(group2).getByRole('button', { name: 'Xem / sửa mã SKU (1 size)' }));
    fireEvent.change(within(group2).getByLabelText('SKU Đen - M'), { target: { value: ' cotton-m ' } });
    await userEvent.click(within(group2).getByRole('button', { name: 'Xem / sửa mã SKU (1 size)' }));
    expect(within(group2).queryByLabelText('SKU Đen - M')).not.toBeInTheDocument();

    // Group 3: valid color but 0 sizes selected.
    await userEvent.click(screen.getByRole('button', { name: 'Thêm màu khác' }));
    const group3 = screen.getByRole('region', { name: 'Nhóm màu 3' });
    fireEvent.change(within(group3).getByLabelText('Màu 3'), { target: { value: 'Trắng' } });
    await userEvent.click(within(group3).getByRole('button', { name: 'M' }));

    fireEvent.submit(screen.getByRole('form', { name: 'Sửa sản phẩm nháp' }));

    const summary = await screen.findByText('Kiểm tra lại giá bán, màu sắc, kích cỡ, số lượng hoặc mã SKU được đánh dấu.');
    const summaryAlert = summary.closest('[role="alert"]');
    expect(summaryAlert).toBeVisible();
    expect(summaryAlert).toHaveFocus();

    expect(screen.getByText('Giá phải là số nguyên từ 1 đến 100.000.000 VND.')).toBeVisible();
    expect(screen.getByLabelText('Giá bán (VND)')).toHaveAttribute('aria-invalid', 'true');
    expect(within(group2).getByLabelText('Màu 2')).toHaveAttribute('aria-invalid', 'true');
    expect(within(group2).getByText(/bị trùng với nhóm màu khác/)).toBeVisible();
    expect(within(group3).getByText('Chọn ít nhất 1 size cho màu này.')).toBeVisible();
    expect(within(group2).getByLabelText('SKU Đen - M')).toHaveAttribute('aria-invalid', 'true');
    expect(within(group2).getByText('SKU bị trùng với biến thể khác trong sản phẩm.')).toBeVisible();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('keeps edited price and added size SKU when the server rejects the save', async () => {
    const onSubmit = renderForm(
      vi.fn<(input: ProductUpdateInput) => Promise<void>>()
        .mockRejectedValue(new ApiError('CONFLICT', 'SKU, đường dẫn hoặc tổ hợp size/màu đã được sử dụng.', 409)),
    );
    fireEvent.change(screen.getByLabelText('Giá bán (VND)'), { target: { value: '199000' } });
    const group1Sizes = screen.getByRole('group', { name: 'Chọn size cho màu 1' });
    await userEvent.click(within(group1Sizes).getByRole('button', { name: 'XL' }));
    await userEvent.click(screen.getByRole('button', { name: 'Xem / sửa mã SKU (3 size)' }));
    fireEvent.change(screen.getByLabelText('SKU đen - XL'), { target: { value: 'COTTON-XL' } });

    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await screen.findByText(/SKU hoặc tổ hợp size\/màu bị trùng/)).toBeVisible();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Giá bán (VND)')).toHaveValue('199000');
    expect(screen.getByLabelText('SKU đen - XL')).toHaveValue('COTTON-XL');
  });

  it('locks unified price, color/size controls, SKU inputs, and add-color action while the page holds an operation', async () => {
    render(
      <MemoryRouter>
        <ProductEditForm product={product} categories={[category]} onSubmit={vi.fn()} disabled />
      </MemoryRouter>,
    );
    expect(screen.getByLabelText('Giá bán (VND)')).toBeDisabled();
    expect(screen.getByLabelText('Màu 1')).toBeDisabled();
    const sizeGroup = screen.getByRole('group', { name: 'Chọn size cho màu 1' });
    expect(within(sizeGroup).getByRole('button', { name: 'M' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Thêm màu khác' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Xem / sửa mã SKU (2 size)' }));
    expect(screen.getByLabelText('SKU đen - M')).toBeDisabled();
  });

  it('shows saved variant stock metrics and links each saved size to /admin/inventory?variantId=...', () => {
    const stockedProduct: Product = {
      ...product,
      variants: [
        {
          id: 'variant-m',
          sku: 'COTTON-M',
          size: 'M',
          color: 'đen',
          price: 250000,
          active: true,
          available: 8,
          inventory: { onHand: 10, reserved: 2, version: 1 },
        },
        {
          id: 'variant-l',
          sku: 'COTTON-L',
          size: 'L',
          color: 'đen',
          price: 250000,
          active: false,
          available: 3,
        },
      ],
    };
    renderForm(undefined, stockedProduct);

    expect(screen.getByText('Số lượng theo size')).toBeVisible();
    expect(screen.getByText('Còn bán: 8')).toBeVisible();
    expect(screen.getByText('(Thực có 10 · Đang giữ 2)')).toBeVisible();
    expect(screen.getByText('Còn bán: 3')).toBeVisible();
    expect(screen.queryByLabelText('SL đen - M')).not.toBeInTheDocument();

    expect(screen.getByRole('link', { name: 'Điều chỉnh kho COTTON-M' })).toHaveAttribute(
      'href',
      '/admin/inventory?variantId=variant-m',
    );
    expect(screen.getByRole('link', { name: 'Điều chỉnh kho COTTON-L' })).toHaveAttribute(
      'href',
      '/admin/inventory?variantId=variant-l',
    );
  });

  it('lets admin enter initialStock for newly added sizes, marks form dirty, validates client-side, and sends initialStock only when > 0', async () => {
    const onDirtyChange = vi.fn();
    const onSubmit = renderForm(undefined, product, onDirtyChange);
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);

    const group1Sizes = screen.getByRole('group', { name: 'Chọn size cho màu 1' });
    await userEvent.click(within(group1Sizes).getByRole('button', { name: 'S' }));
    await userEvent.click(within(group1Sizes).getByRole('button', { name: 'XL' }));
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);

    const stockS = screen.getByLabelText('SL đen - S');
    const stockXL = screen.getByLabelText('SL đen - XL');
    expect(stockS).toHaveValue('0');
    expect(stockXL).toHaveValue('0');

    fireEvent.change(stockXL, { target: { value: '-5' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Sửa sản phẩm nháp' }));
    expect(await screen.findByText('Số lượng phải là số nguyên từ 0 đến 1.000.000.')).toBeVisible();
    expect(stockXL).toHaveAttribute('aria-invalid', 'true');
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(stockXL, { target: { value: '14' } });
    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    const variants = submitted(onSubmit).variants;
    expect(variants).toEqual([
      { sku: 'AO-COTTON-DEN-S', size: 'S', color: 'đen', price: 250000, active: true },
      { id: 'variant-m', sku: 'COTTON-M', size: 'M', color: 'đen', price: 250000, active: true },
      { id: 'variant-l', sku: 'COTTON-L', size: 'L', color: 'đen', price: 250000, active: false },
      { sku: 'AO-COTTON-DEN-XL', size: 'XL', color: 'đen', price: 250000, active: true, initialStock: 14 },
    ]);
    expect(variants[0]).not.toHaveProperty('initialStock');
    expect(variants[1]).not.toHaveProperty('initialStock');
    expect(variants[2]).not.toHaveProperty('initialStock');
  });

  it('maps server initialStock validation errors and clears them when removing an unsaved color group', async () => {
    const onSubmit = renderForm(
      vi.fn<(input: ProductUpdateInput) => Promise<void>>()
        .mockRejectedValue(
          new ApiError('VALIDATION_ERROR', 'Thông tin chưa hợp lệ.', 400, [
            { field: 'variants.2.initialStock', message: 'Số lượng vượt quá giới hạn.' },
          ]),
        ),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Thêm màu khác' }));
    const group2 = screen.getByRole('region', { name: 'Nhóm màu 2' });
    fireEvent.change(within(group2).getByLabelText('Màu 2'), { target: { value: 'Be' } });
    fireEvent.change(within(group2).getByLabelText('SL Be - M'), { target: { value: '9' } });

    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await screen.findByText('Số lượng vượt quá giới hạn.')).toBeVisible();
    expect(within(group2).getByLabelText('SL Be - M')).toHaveAttribute('aria-invalid', 'true');
    expect(onSubmit).toHaveBeenCalledTimes(1);

    await userEvent.click(within(group2).getByRole('button', { name: 'Xóa màu 2' }));
    expect(screen.queryByText('Số lượng vượt quá giới hạn.')).not.toBeInTheDocument();
  });
});
