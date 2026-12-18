import { Box, Button, FormHelperText, Paper, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { ExpandIcon, PlusIcon } from '../../../../shared/ui/icons';
import { adminPalette } from '../../../../theme/adminTheme';
import type { ProductSize } from '../api/products.api';
import { hasSavedVariants, totalVariantCount, visibleSizesForGroup, type ColorGroupDraft } from './colorGroups';
import { SizeStockSection } from './SizeStockSection';
import { maxVariants } from './variantDrafts';

interface Props {
  idPrefix: string;
  mode: 'create' | 'edit';
  groups: ColorGroupDraft[];
  colorErrors: Record<string, string>;
  sizeErrors: Record<string, string>;
  skuErrors: Record<string, string>;
  stockErrors: Record<string, string>;
  disabled: boolean;
  onColorChange: (groupKey: string, color: string) => void;
  onToggleSize: (groupKey: string, size: ProductSize) => void;
  onSkuChange: (groupKey: string, size: ProductSize, sku: string) => void;
  onInitialStockChange: (groupKey: string, size: ProductSize, value: string) => void;
  onAddGroup: () => void;
  onRemoveGroup: (groupKey: string) => void;
}

export function ColorGroupsEditor({
  idPrefix,
  mode,
  groups,
  colorErrors,
  sizeErrors,
  skuErrors,
  stockErrors,
  disabled,
  onColorChange,
  onToggleSize,
  onSkuChange,
  onInitialStockChange,
  onAddGroup,
  onRemoveGroup,
}: Props) {
  const [openSkuGroups, setOpenSkuGroups] = useState<Record<string, boolean>>({});
  const totalVariants = totalVariantCount(groups);

  return (
    <Box component="fieldset" sx={{ m: 0, p: 0, border: 0, minWidth: 0 }}>
      <Typography component="legend" variant="h5" sx={{ mb: 0.75 }}>
        Màu sắc & kích cỡ
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
        {mode === 'edit'
          ? 'Chọn từng màu rồi bấm chọn các size có bán. Size đã lưu xem tồn tại chỗ hoặc mở mục Tồn kho; size mới thêm có thể nhập số lượng ban đầu ngay.'
          : 'Chọn từng màu, bấm chọn các size có bán và nhập số lượng ban đầu nếu có sẵn hàng (để 0 nếu nhập kho sau).'}
      </Typography>

      <Stack spacing={2}>
        {groups.map((group, index) => {
          const colorError = colorErrors[group.key];
          const sizeError = sizeErrors[group.key];
          const canRemove = groups.length > 1 && !hasSavedVariants(group);
          const inactiveSavedSizes = group.sizes.filter((row) => row.id !== undefined && !row.active);
          const hasSkuError = group.sizes.some((row) => Boolean(skuErrors[row.key]));
          const skuOpen = Boolean(openSkuGroups[group.key]) || hasSkuError;
          const colorLabel = group.color.trim() || `màu ${index + 1}`;
          const skuPanelId = `${idPrefix}-sku-panel-${group.key}`;

          return (
            <Paper
              key={group.key}
              component="section"
              aria-label={`Nhóm màu ${index + 1}`}
              variant="outlined"
              sx={{ p: 2.5, bgcolor: adminPalette.surfaceMuted, borderRadius: '10px', minWidth: 0 }}
            >
              <Stack spacing={2}>
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={1.5}
                  sx={{ alignItems: { xs: 'stretch', sm: 'flex-start' } }}
                >
                  <TextField
                    id={`${idPrefix}-color-${group.key}`}
                    label={`Màu ${index + 1}`}
                    placeholder="Ví dụ: Đen, Trắng, Be…"
                    value={group.color}
                    disabled={disabled}
                    onChange={(event) => onColorChange(group.key, event.target.value)}
                    error={Boolean(colorError)}
                    helperText={colorError}
                    slotProps={{ htmlInput: { required: true, maxLength: 40 } }}
                  />
                  {canRemove && (
                    <Button
                      type="button"
                      variant="text"
                      color="error"
                      size="small"
                      disabled={disabled}
                      onClick={() => onRemoveGroup(group.key)}
                      aria-label={`Xóa màu ${index + 1}`}
                      sx={{
                        flexShrink: 0,
                        alignSelf: { xs: 'flex-end', sm: 'center' },
                        minHeight: 40,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Xóa màu
                    </Button>
                  )}
                </Stack>

                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 500, mb: 1, color: adminPalette.ink }}>
                    Chọn size
                  </Typography>
                  <Box
                    role="group"
                    aria-label={`Chọn size cho màu ${index + 1}`}
                    sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}
                  >
                    {visibleSizesForGroup(group).map((size) => {
                      const existing = group.sizes.find((row) => row.size === size);
                      const isActive = Boolean(existing?.active);
                      const isInactiveSaved = Boolean(existing?.id !== undefined && !existing.active);
                      const atLimit = !existing && totalVariants >= maxVariants;

                      return (
                        <Button
                          key={size}
                          type="button"
                          size="small"
                          variant={isActive ? 'contained' : 'outlined'}
                          color={isActive ? 'primary' : 'inherit'}
                          aria-pressed={isActive}
                          {...(isInactiveSaved ? { 'aria-label': `${size} (đang tắt)` } : {})}
                          disabled={disabled || atLimit}
                          onClick={() => onToggleSize(group.key, size)}
                          sx={{
                            minWidth: 52,
                            minHeight: 36,
                            px: 1.5,
                            ...(isActive
                              ? {}
                              : isInactiveSaved
                                ? {
                                    borderStyle: 'dashed',
                                    borderColor: adminPalette.borderStrong,
                                    color: adminPalette.inkMuted,
                                    bgcolor: adminPalette.surface,
                                    textDecoration: 'line-through',
                                  }
                                : {
                                    borderColor: adminPalette.borderStrong,
                                    color: adminPalette.ink,
                                    bgcolor: adminPalette.surface,
                                    '&:hover': {
                                      bgcolor: adminPalette.primarySoft,
                                      borderColor: adminPalette.primary,
                                    },
                                  }),
                          }}
                        >
                          {size}
                        </Button>
                      );
                    })}
                  </Box>

                  {inactiveSavedSizes.length > 0 && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                      Size đang tạm tắt bán: {inactiveSavedSizes.map((row) => row.size).join(', ')} (bấm lại để bật bán).
                    </Typography>
                  )}
                  {sizeError && (
                    <FormHelperText error sx={{ mx: 0, mt: 0.75 }}>
                      {sizeError}
                    </FormHelperText>
                  )}
                </Box>

                <SizeStockSection
                  idPrefix={idPrefix}
                  group={group}
                  colorLabel={colorLabel}
                  stockErrors={stockErrors}
                  disabled={disabled}
                  onInitialStockChange={onInitialStockChange}
                />

                <Box sx={{ borderTop: `1px solid ${adminPalette.border}`, pt: 1.25 }}>
                  <Button
                    type="button"
                    variant="text"
                    size="small"
                    disabled={hasSkuError}
                    aria-expanded={skuOpen}
                    {...(skuOpen ? { 'aria-controls': skuPanelId } : {})}
                    onClick={() => setOpenSkuGroups((prev) => ({ ...prev, [group.key]: !skuOpen }))}
                    endIcon={(
                      <ExpandIcon
                        fontSize="small"
                        sx={{ transform: skuOpen ? 'rotate(180deg)' : 'none', transition: 'transform 150ms ease' }}
                      />
                    )}
                    sx={{ color: adminPalette.inkMuted, px: 0.5, minHeight: 32 }}
                  >
                    {`Xem / sửa mã SKU (${group.sizes.length} size)`}
                  </Button>

                  {skuOpen && (
                    <Box id={skuPanelId} sx={{ mt: 1.5 }}>
                      {group.sizes.length === 0 ? (
                        <Typography variant="body2" color="text.secondary">
                          Chưa chọn size nào cho màu này.
                        </Typography>
                      ) : (
                        <Stack spacing={1.5}>
                          {group.sizes.map((row) => (
                            <Stack
                              key={row.key}
                              direction={{ xs: 'column', sm: 'row' }}
                              spacing={1.25}
                              sx={{ alignItems: { xs: 'stretch', sm: 'center' } }}
                            >
                              <Typography
                                variant="body2"
                                sx={{
                                  minWidth: { sm: 108 },
                                  fontWeight: 600,
                                  color: row.active ? adminPalette.ink : adminPalette.inkMuted,
                                  textDecoration: row.active ? 'none' : 'line-through',
                                  flexShrink: 0,
                                }}
                              >
                                {row.active ? row.size : `${row.size} (đang tắt)`}
                              </Typography>
                              <TextField
                                id={`${idPrefix}-sku-${row.key}`}
                                size="small"
                                label={`SKU ${colorLabel} - ${row.size}`}
                                value={row.sku}
                                disabled={disabled}
                                onChange={(event) => onSkuChange(group.key, row.size, event.target.value)}
                                error={Boolean(skuErrors[row.key])}
                                helperText={skuErrors[row.key]}
                                slotProps={{ htmlInput: { maxLength: 64 } }}
                              />
                            </Stack>
                          ))}
                        </Stack>
                      )}
                    </Box>
                  )}
                </Box>
              </Stack>
            </Paper>
          );
        })}
      </Stack>

      <Stack direction="row" useFlexGap spacing={1.5} sx={{ mt: 2, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button
          type="button"
          variant="outlined"
          startIcon={<PlusIcon fontSize="small" />}
          disabled={disabled || totalVariants >= maxVariants}
          onClick={onAddGroup}
        >
          Thêm màu khác
        </Button>
        <Typography variant="caption" color="text.secondary">
          Tổng cộng {totalVariants}/{maxVariants} biến thể
        </Typography>
      </Stack>
    </Box>
  );
}
