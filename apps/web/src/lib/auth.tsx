import { createContext, useContext, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, setCsrf } from './api';

export interface Me {
  id: string; kind: 'STAFF' | 'ADVERTISER' | 'HOST'; name: string; role: string | null; permissions: string[];
  mfaPassed: boolean; requires2fa: boolean; totpEnabled: boolean;
}
interface Ctx { me: Me | null; loading: boolean; refresh: () => Promise<unknown>; can: (p: string) => boolean; logout: () => Promise<void> }
const AuthCtx = createContext<Ctx>({ me: null, loading: true, refresh: async () => {}, can: () => false, logout: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      const r = await api.get<{ user: Me | null; csrf?: string }>('/api/auth/me');
      setCsrf(r.csrf);
      return r.user;
    },
    staleTime: 60_000,
  });
  const me = q.data ?? null;
  const value: Ctx = {
    me,
    loading: q.isLoading,
    refresh: () => q.refetch(),
    can: (p) => !!me?.permissions.includes(p),
    logout: async () => {
      await api.post('/api/auth/logout').catch(() => undefined);
      setCsrf(null);
      qc.clear();
      location.href = '/';
    },
  };
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);
