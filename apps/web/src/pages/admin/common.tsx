import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { Loading, Section } from '../../ui/kit';

export function History({ type, id }: { type: string; id: string }) {
  const q = useQuery({ queryKey: ['history', type, id], queryFn: () => api.get<any[]>(`/api/admin/history/${type}/${id}`) });
  if (q.isLoading) return <Loading />;
  return (
    <Section title="היסטוריית שינויים">
      <div className="grid gap-0">
        {(q.data ?? []).map((r) => (
          <div key={r.id} className="py-2.5 border-b border-sand-100 last:border-0 text-sm grid sm:grid-cols-[150px_1fr_auto] gap-1 sm:gap-4">
            <span className="text-navy-400 num">{dateTime(r.at)}</span>
            <span><span className="font-medium">{r.action}</span>{r.reason && <span className="text-navy-500"> · {r.reason}</span>}</span>
            <span className="text-navy-400 text-xs">{r.actorLabel ?? r.actorType}</span>
          </div>
        ))}
        {!q.data?.length && <div className="text-sm text-navy-400">אין היסטוריה</div>}
      </div>
    </Section>
  );
}

export function useExport() {
  return (path: string) => window.open(path, '_blank');
}
