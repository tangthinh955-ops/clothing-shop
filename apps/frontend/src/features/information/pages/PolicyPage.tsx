import { Box, Link, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { request } from '../../../shared/api/client';
import { pageTitle, seller } from '../../../shared/shop';
import { formatMoney } from '../../catalog/catalogFormat';
import type { PolicyContent } from '../content/policies';

interface PublicShopSettings {
  shippingFeeVnd: number;
  bankDeadlineMinutes: number;
}

export function PolicyPage({ policy }: { policy: PolicyContent }) {
  const isShipping = policy.path === 'shipping';
  const publicSettings = useQuery({
    queryKey: ['shop-settings', 'public'],
    queryFn: () => request<PublicShopSettings>('/shop-settings/public'),
    enabled: isShipping,
    retry: false,
  });
  const liveShippingFee = isShipping ? publicSettings.data?.shippingFeeVnd : undefined;

  return <Box sx={{ maxWidth: 720, py: 7 }}>
    <title>{pageTitle(policy.title)}</title>
    <Typography variant="h3" component="h1" sx={{ mb: 3 }}>{policy.title}</Typography>
    <Stack spacing={3}>
      {policy.sections.map((section) => <Box component="section" key={section.heading}>
        <Typography variant="h6" component="h2" sx={{ mb: 1 }}>{section.heading}</Typography>
        {section.paragraphs.map((paragraph) => {
          const text = typeof liveShippingFee === 'number'
            ? paragraph.replace('30.000đ', formatMoney(liveShippingFee))
            : paragraph;
          return <Typography key={paragraph} sx={{ mb: 0.75 }}>{text}</Typography>;
        })}
      </Box>)}
      {policy.path === 'contact' && <Link href={seller.instagram.url} target="_blank" rel="noopener noreferrer">
        Instagram @{seller.instagram.handle}
      </Link>}
    </Stack>
  </Box>;
}
