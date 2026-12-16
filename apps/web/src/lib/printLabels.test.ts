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

  it('preenche as colunas da bobina em ordem e deixa a última coluna vazia se sobrar uma etiqueta', () => {
    expect(paginateLabels(['P', 'M', 'G'], 'roll')).toEqual([['P', 'M'], ['G']]);
  });

  it('usa um adesivo por cópia solicitada na bobina', () => {
    expect(paginateLabels(['P', 'P'], 'roll')).toEqual([['P', 'P']]);
  });

  it('mantém duas etiquetas por avanço na bobina girada', () => {
    expect(paginateLabels(['P', 'M', 'G'], 'roll-rotated')).toEqual([['P', 'M'], ['G']]);
  });
});
