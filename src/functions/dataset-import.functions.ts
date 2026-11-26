import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { IMPORT_MAX_BYTES } from '@/lib/research/dataset-import';

export const historicalDatasetImport = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ text: z.string().max(IMPORT_MAX_BYTES), format: z.enum(['csv', 'jsonl']), commit: z.boolean().default(false) }))
  .handler(async () => {
    throw new Error(
      'Historical gap recovery is permanently stopped. Preserved historical archives remain intact while prospective live collection continues.',
    );
  });
