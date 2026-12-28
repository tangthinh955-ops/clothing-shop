import { Box, Stack, Typography } from '@mui/material';
import { useState } from 'react';
import { adminPalette, adminRadius } from '../../../../theme/adminTheme';
import { formatMoney } from '../../../catalog/catalogFormat';
import type { DashboardRevenueDay } from '../api/dashboard.api';

function shortDay(isoDate: string): string {
  const parts = isoDate.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : isoDate;
}

function compactVnd(amount: number): string {
  if (amount >= 1_000_000) return `${(amount / 1_000_000).toFixed(amount % 1_000_000 === 0 ? 0 : 1).replace('.', ',')}tr`;
  if (amount >= 1_000) return `${Math.round(amount / 1_000)}k`;
  return String(amount);
}

interface Props {
  days: DashboardRevenueDay[];
}

export function RevenueChart({ days }: Props) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const maxVal = Math.max(...days.map((day) => Math.max(day.deliveredRevenueVnd, day.orderValueVnd)), 0);
  const activeDay = activeIndex !== null ? days[activeIndex] : days[days.length - 1];
  const hasAnyValue = maxVal > 0;

  // Chart coordinate box: responsive SVG scaled cleanly with viewBox.
  const width = 560;
  const height = 210;
  const padLeft = 48;
  const padRight = 12;
  const padTop = 16;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const step = days.length > 0 ? plotW / days.length : plotW;
  const barW = Math.max(6, Math.min(28, step * 0.56));
  const labelStride = days.length > 10 ? Math.ceil(days.length / 6) : 1;

  const ticks = hasAnyValue ? [0, Math.round(maxVal / 2), maxVal] : [0];

  return <Stack spacing={2}>
    <Stack direction={{ xs: 'column', sm: 'row' }} useFlexGap sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, gap: 1 }}>
      <Stack direction="row" useFlexGap sx={{ gap: 2, flexWrap: 'wrap' }}>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
          <Box aria-hidden sx={{ width: 12, height: 12, borderRadius: '3px', bgcolor: adminPalette.primary }} />
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>Doanh thu đã giao</Typography>
        </Stack>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
          <Box aria-hidden sx={{ width: 12, height: 12, borderRadius: '3px', bgcolor: adminPalette.chartSecondary }} />
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>Tổng giá trị đơn (trừ đơn hủy)</Typography>
        </Stack>
      </Stack>
      {activeDay && <Typography variant="caption" sx={{ color: 'text.primary', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>
        Ngày {shortDay(activeDay.date)}: đã giao {formatMoney(activeDay.deliveredRevenueVnd)} · đặt mới {formatMoney(activeDay.orderValueVnd)} ({activeDay.ordersCount} đơn)
      </Typography>}
    </Stack>

    {!hasAnyValue ? (
      <Box sx={{
        py: 6, px: 2, textAlign: 'center', borderRadius: adminRadius.sm,
        bgcolor: adminPalette.surfaceMuted, border: `1px dashed ${adminPalette.borderStrong}`,
      }}>
        <Typography variant="body2" color="text.secondary">
          Chưa có phát sinh đơn hàng trong khoảng thời gian này. Biểu đồ sẽ tự cập nhật khi có đơn mới hoặc đơn giao thành công.
        </Typography>
      </Box>
    ) : (
      <Box sx={{ width: '100%', overflow: 'hidden' }}>
        <Box
          component="svg"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Biểu đồ doanh thu theo ngày"
          sx={{
            width: '100%',
            height: 'auto',
            display: 'block',
            '& g[role="button"]:focus-visible': {
              outline: `2px solid ${adminPalette.primary}`,
              outlineOffset: '2px',
            },
          }}
        >
          {ticks.map((tick) => {
            const y = padTop + plotH - (maxVal > 0 ? (tick / maxVal) * plotH : 0);
            return <g key={tick}>
              <line x1={padLeft} x2={width - padRight} y1={y} y2={y} stroke={adminPalette.border} strokeDasharray={tick === 0 ? undefined : '3 3'} />
              <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize="11" fill={adminPalette.inkMuted}>{compactVnd(tick)}</text>
            </g>;
          })}

          {days.map((day, index) => {
            const centerX = padLeft + index * step + step / 2;
            const x = centerX - barW / 2;
            const orderH = maxVal > 0 ? (day.orderValueVnd / maxVal) * plotH : 0;
            const deliveredH = maxVal > 0 ? (day.deliveredRevenueVnd / maxVal) * plotH : 0;
            const showLabel = index % labelStride === 0 || index === days.length - 1;
            const isSelected = activeIndex === index;
            return <g
              key={day.date}
              tabIndex={0}
              role="button"
              aria-label={`Ngày ${shortDay(day.date)}: doanh thu đã giao ${formatMoney(day.deliveredRevenueVnd)}, đặt mới ${formatMoney(day.orderValueVnd)} (${day.ordersCount} đơn)`}
              onMouseEnter={() => setActiveIndex(index)}
              onFocus={() => setActiveIndex(index)}
              onMouseLeave={() => setActiveIndex(null)}
              onBlur={() => setActiveIndex(null)}
              style={{ cursor: 'pointer' }}
            >
              <rect x={centerX - step / 2} y={padTop} width={step} height={plotH} fill={isSelected ? adminPalette.chartHoverTint : 'transparent'} />
              {orderH > 0 && (
                <rect x={x} y={padTop + plotH - orderH} width={barW} height={Math.max(2, orderH)} rx={3} fill={adminPalette.chartSecondary} />
              )}
              {deliveredH > 0 && (
                <rect x={x} y={padTop + plotH - deliveredH} width={barW} height={Math.max(2, deliveredH)} rx={3} fill={adminPalette.primary} />
              )}
              {showLabel && (
                <text x={centerX} y={height - 8} textAnchor="middle" fontSize="11"
                  fontWeight={isSelected ? 700 : 400} fill={isSelected ? adminPalette.ink : adminPalette.inkMuted}>
                  {shortDay(day.date)}
                </text>
              )}
            </g>;
          })}
        </Box>
      </Box>
    )}
  </Stack>;
}
