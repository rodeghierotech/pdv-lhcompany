import { describe, expect, it } from 'vitest';
import { paginateLabels } from './printLabels';

describe('paginação de etiquetas', () => {
  it('agrupa variantes e cópias na mesma folha A4, mantendo a ordem', () => {
    expect(paginateLabels(['P', 'P', 'M', 'M', 'M'], 'sheet')).toEqual([['P', 'P', 'M', 'M', 'M']]);
  });

  it('começa outra folha somente depois de 24 etiquetas', () => {
    const labels = Array.from({ length: 25 }, (_, index) => index);
    expect(paginateLabels(labels, 'sheet')).toEqual([labels.slice(0, 24), [24]]);
  });

  it('agrupa duas etiquetas por avanço na bobina', () => {
    expect(paginateLabels(['P', 'P', 'M'], 'roll')).toEqual([['P', 'P'], ['M']]);
  });

  it('mantém a bobina sem páginas extras quando fecha um par', () => {
    expect(paginateLabels(['P', 'M'], 'roll')).toEqual([['P', 'M']]);
  });
});
