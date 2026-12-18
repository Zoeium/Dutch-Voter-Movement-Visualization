import {describe, expect, it} from 'vitest';
import type {ComparisonRow} from '@/data/loader';
import {translations, type TranslationKey} from '@/i18n';
import {formatElectionLabel} from '@/components/diagramUtils';
import {comparisonColumns, comparisonCsv} from '@/components/comparisonColumns';

const nl = (key: TranslationKey) => translations.nl[key];

const row: ComparisonRow = {
  partyId: 'vvd',
  label: 'VVD',
  color: '#1e3a8a',
  votesA: 2_279_130,
  votesB: 1_589_519,
  voteChange: -689_611,
  shareA: 21.87,
  shareB: 15.04,
  shareChange: -6.83,
  seatsA: 34,
  seatsB: null,
  seatChange: null,
};

describe('comparison columns', () => {
  it('heads every column in the interface language, naming the elections compared', () => {
    const columns = comparisonColumns('1974-02', '2021', nl, 'nl');
    expect(columns.map((column) => column.key)).toEqual([
      'label', 'votesA', 'votesB', 'voteChange', 'shareA', 'shareB', 'shareChange', 'seatsA', 'seatsB', 'seatChange',
    ]);
    expect(columns.map((column) => column.label)).toEqual([
      nl('compareParty'),
      `${nl('compareVotes')} (${formatElectionLabel('1974-02', 'nl')})`,
      `${nl('compareVotes')} (2021)`,
      nl('compareVoteChange'),
      `${nl('compareVoteShare')} (${formatElectionLabel('1974-02', 'nl')})`,
      `${nl('compareVoteShare')} (2021)`,
      nl('compareShareChange'),
      `${nl('compareSeats')} (${formatElectionLabel('1974-02', 'nl')})`,
      `${nl('compareSeats')} (2021)`,
      nl('compareSeatChange'),
    ]);
  });

  it('gives the rows of a CSV file: shares with one decimal, and empty cells without seats', () => {
    const columns = comparisonColumns('2021', '2023', nl, 'nl');
    const csv = comparisonCsv(columns, [row]);
    expect(csv.headers).toEqual(columns.map((column) => column.label));
    expect(csv.rows).toEqual([['VVD', 2_279_130, 1_589_519, -689_611, '21.9', '15.0', '-6.8', 34, '', '']]);
  });
});
