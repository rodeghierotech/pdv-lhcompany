import { describe, expect, it } from 'vitest';
import { paginateLabels } from './printLabels';

describe('paginação de etiquetas', () => {
  it('preenche as colunas da bobina em ordem e deixa a última coluna vazia se sobrar uma etiqueta', () => {
    expect(paginateLabels(['P', 'M', 'G'])).toEqual([['P', 'M'], ['G']]);
  });

  it('usa um adesivo por cópia solicitada na bobina', () => {
    expect(paginateLabels(['P', 'P'])).toEqual([['P', 'P']]);
  });
});
