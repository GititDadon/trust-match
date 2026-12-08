import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export function useEnvInfo() {
  return useQuery({
    queryKey: ['healthz'],
    queryFn: () => api.get<{ ok: boolean; env: string; sandbox: { payments: string; messaging: string; documents: string; ai: string } }>('/healthz'),
    staleTime: Infinity,
  });
}
export const useIsSandbox = () => {
  const q = useEnvInfo();
  return !q.data || q.data.sandbox.payments === 'sandbox' || q.data.sandbox.messaging === 'sandbox';
};
