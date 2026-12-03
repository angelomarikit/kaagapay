import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import type { CashFund, EncoderCategory } from '@/lib/encoder'

/** Funds and categories the encoder works with. Cached; they change rarely. */
export function useEncoderCatalog() {
  const categories = useQuery({
    queryKey: ['encoder-categories'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('encoder_categories')
        .select('id, kind, code, name, section, fund_code, entry_mode, module_hint, confirmed, sort_order, is_active, account_id, system_account_codes, system_source_types, system_side')
        .order('sort_order')
      if (error) throw error
      return (data ?? []) as EncoderCategory[]
    },
    staleTime: 5 * 60 * 1000,
  })
  const funds = useQuery({
    queryKey: ['cash-funds'],
    queryFn: async () => {
      const { data, error } = await supabase.from('cash_funds').select('code, name, sort_order, is_active').order('sort_order')
      if (error) throw error
      return (data ?? []) as CashFund[]
    },
    staleTime: 5 * 60 * 1000,
  })
  return {
    categories: categories.data ?? [],
    funds: funds.data ?? [],
    isLoading: categories.isLoading || funds.isLoading,
    error: (categories.error ?? funds.error) as Error | null,
  }
}
