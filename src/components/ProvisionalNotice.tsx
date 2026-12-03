import {TriangleAlert} from 'lucide-react';
import type {ElectionYear} from '@/types';
import {useI18n} from '@/theme';
import {fillTemplate, formatElectionLabel, formatFullDate} from '@/components/diagramUtils';

/**
 * A note above every view while a country has provisional results: an early count that
 * will be replaced by the official results.
 */
export default function ProvisionalNotice({elections}: Readonly<{ elections: ElectionYear[] }>) {
  const {lang, t} = useI18n();
  const provisional = elections.filter((election) => election.voteTotals.status === 'provisional');
  if (provisional.length === 0) return null;

  return (
    <div className="mb-6 sm:mb-8 space-y-3">
      {provisional.map(({year, voteTotals}) => {
        const election = formatElectionLabel(year, lang);
        const details = [
          voteTotals.reported_at && fillTemplate(t('provisionalReported'), {date: formatFullDate(voteTotals.reported_at, lang)}),
          voteTotals.counted_percent !== undefined && fillTemplate(t('provisionalCounted'), {percent: voteTotals.counted_percent}),
        ].filter(Boolean);
        return (
          <section
            key={year}
            aria-label={`${t('provisionalTitle')} ${election}`}
            className="flex gap-3 items-start rounded-lg border border-app-warn bg-app-card px-4 py-3 text-sm"
          >
            <TriangleAlert className="w-5 h-5 shrink-0 text-app-warn" aria-hidden="true"/>
            <div>
              <p className="font-semibold text-app-warn">{t('provisionalTitle')}</p>
              <p className="text-app-text">{fillTemplate(t('provisionalNotice'), {election})}</p>
              {details.length > 0 && <p className="mt-1 text-app-muted">{details.join(' · ')}</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}
