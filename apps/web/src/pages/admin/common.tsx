import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { Button, Empty, ErrorBox, Loading, Section, cx } from '../../ui/kit';

/** Activity history as a vertical timeline (who, what, why, when). `limit` shows the latest entries with a link to the rest. */
export function History({ type, id, limit, onMore, title = 'היסטוריית שינויים' }: { type: string; id: string; limit?: number; onMore?: () => void; title?: string }) {
  const q = useQuery({ queryKey: ['history', type, id], queryFn: () => api.get<any[]>(`/api/admin/history/${type}/${id}`) });
  const rows = q.data ?? [];
  const shown = limit ? rows.slice(0, limit) : rows;
  return (
    <Section title={title} actions={limit && rows.length > limit && onMore ? <Button size="sm" variant="ghost" onClick={onMore}>לכל ההיסטוריה ({rows.length})</Button> : undefined}>
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : !rows.length ? <Empty title="אין עדיין פעילות מתועדת" /> : (
        <ol className="relative ms-1.5">
          {shown.map((r, i) => (
            <li key={r.id} className="relative ps-6 pb-4 last:pb-0">
              {i < shown.length - 1 && <span aria-hidden="true" className="absolute start-[3px] top-3 bottom-0 w-px bg-sand-300" />}
              <span aria-hidden="true" className={cx('absolute start-0 top-1.5 size-[7px] rounded-full ring-4 ring-white', r.actorType === 'SYSTEM' ? 'bg-navy-300' : 'bg-teal-600')} />
              <div className="text-sm leading-5"><span className="font-medium text-navy-800">{r.action}</span>{r.reason && <span className="text-navy-500"> · {r.reason}</span>}</div>
              <div className="text-xs text-navy-500 mt-0.5"><span className="num">{dateTime(r.at)}</span> · {r.actorLabel ?? (r.actorType === 'SYSTEM' ? 'מערכת' : r.actorType)}</div>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

/** Links to the records related to the one on screen (host, plaque, card, payments) so staff move between them in one click. */
export function Related({ items }: { items: ({ label: string; value: ReactNode; to?: string; href?: string } | false | null | undefined)[] }) {
  const list = items.filter(Boolean) as { label: string; value: ReactNode; to?: string; href?: string }[];
  if (!list.length) return null;
  const chip = 'inline-flex items-center gap-2 h-9 ps-3 pe-3.5 rounded-xl bg-white border border-sand-200 text-sm hover:border-navy-300 hover:shadow-sm transition max-w-full';
  return (
    <nav aria-label="רשומות קשורות" className="flex flex-wrap gap-2 -mt-1">
      {list.map((x, i) => {
        const inner = <><span className="text-navy-500 text-xs shrink-0">{x.label}</span><span className="font-medium text-navy-800 truncate">{x.value}</span><span aria-hidden="true" className="text-navy-300">←</span></>;
        return x.to ? <Link key={i} to={x.to} className={chip}>{inner}</Link> : <a key={i} href={x.href} target="_blank" rel="noreferrer" className={chip}>{inner}</a>;
      })}
    </nav>
  );
}

export function useExport() {
  return (path: string) => window.open(path, '_blank');
}
