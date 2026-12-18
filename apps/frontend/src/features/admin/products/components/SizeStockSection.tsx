import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import { Link } from 'react-router';
import { adminPalette } from '../../../../theme/adminTheme';
import type { ProductSize } from '../api/products.api';
import type { ColorGroupDraft } from './colorGroups';

interface Props {
  idPrefix: string;
  group: ColorGroupDraft;
  colorLabel: string;
  stockErrors: Record<string, string>;
  disabled: boolean;
  onInitialStockChange: (groupKey: string, size: ProductSize, value: string) => void;
}

export function SizeStockSection({
  idPrefix,
  group,
  colorLabel,
  stockErrors,
  disabled,
  onInitialStockChange,
}: Props) {
  if (group.sizes.length === 0) return null;

  return (
    <Box sx={{ borderTop: `1px solid ${adminPalette.border}`, pt: 1.5, minWidth: 0 }}>
      <Typography variant="body2" sx={{ fontWeight: 500, mb: 1.25, color: adminPalette.ink }}>
        Số lượng theo size
      </Typography>
      <Stack spacing={1.25}>
        {group.sizes.map((row) => (
          row.id === undefined ? (
            <Stack
              key={row.key}
              direction="row"
              spacing={1.25}
              sx={{ alignItems: 'flex-start', minWidth: 0 }}
            >
              <Box
                component="span"
                aria-hidden="true"
                sx={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  minWidth: 44,
                  height: 40,
                  px: 1.25,
                  borderRadius: '8px',
                  border: `1px solid ${adminPalette.border}`,
                  bgcolor: adminPalette.surface,
                  color: adminPalette.ink,
                  fontWeight: 600,
                  fontSize: '0.875rem',
                  flexShrink: 0,
                }}
              >
                {row.size}
              </Box>
              <TextField
                id={`${idPrefix}-stock-${row.key}`}
                size="small"
                label={`SL ${colorLabel} - ${row.size}`}
                value={row.initialStock}
                disabled={disabled}
                onChange={(event) => onInitialStockChange(group.key, row.size, event.target.value)}
                error={Boolean(stockErrors[row.key])}
                helperText={stockErrors[row.key]}
                slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 7 } }}
                sx={{ maxWidth: { sm: 180 }, minWidth: 0 }}
              />
            </Stack>
          ) : (
            <Stack
              key={row.key}
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.25}
              sx={{
                alignItems: { xs: 'stretch', sm: 'center' },
                justifyContent: 'space-between',
                p: 1.25,
                borderRadius: '8px',
                border: `1px solid ${adminPalette.border}`,
                bgcolor: adminPalette.surface,
                minWidth: 0,
              }}
            >
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={{ xs: 0.5, sm: 1.5 }}
                sx={{ alignItems: { xs: 'flex-start', sm: 'center' }, minWidth: 0, flex: 1 }}
              >
                <Typography
                  variant="body2"
                  sx={{
                    minWidth: { sm: 96 },
                    fontWeight: 600,
                    color: row.active ? adminPalette.ink : adminPalette.inkMuted,
                    textDecoration: row.active ? 'none' : 'line-through',
                    flexShrink: 0,
                  }}
                >
                  {row.active ? row.size : `${row.size} (đang tắt)`}
                </Typography>
                <Box sx={{ minWidth: 0 }}>
                  <Typography
                    variant="body2"
                    sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: adminPalette.ink }}
                  >
                    {`Còn bán: ${row.available ?? 0}`}
                  </Typography>
                  {row.onHand !== undefined && row.reserved !== undefined && (
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ display: 'block', fontVariantNumeric: 'tabular-nums' }}
                    >
                      {`(Thực có ${row.onHand} · Đang giữ ${row.reserved})`}
                    </Typography>
                  )}
                </Box>
              </Stack>
              {disabled ? (
                <Button
                  type="button"
                  size="small"
                  variant="outlined"
                  disabled
                  aria-label={`Điều chỉnh kho ${row.sku}`}
                  sx={{ flexShrink: 0, alignSelf: { xs: 'flex-start', sm: 'center' }, whiteSpace: 'nowrap' }}
                >
                  Điều chỉnh kho
                </Button>
              ) : (
                <Button
                  component={Link}
                  to={`/admin/inventory?variantId=${encodeURIComponent(row.id)}`}
                  size="small"
                  variant="outlined"
                  aria-label={`Điều chỉnh kho ${row.sku}`}
                  sx={{ flexShrink: 0, alignSelf: { xs: 'flex-start', sm: 'center' }, whiteSpace: 'nowrap' }}
                >
                  Điều chỉnh kho
                </Button>
              )}
            </Stack>
          )
        ))}
      </Stack>
    </Box>
  );
}
