import { describe, expect, it } from 'vitest';
import { encodeBarcode } from './barcode';

describe('Code 128', () => {
  it('codifica início, dados, checksum e parada com áreas de silêncio', () => {
    expect(encodeBarcode('A')).toEqual({
      width: 66,
      bars: [
        [10, 2],
        [13, 1],
        [16, 1],
        [21, 1],
        [23, 1],
        [27, 2],
        [32, 1],
        [36, 1],
        [38, 2],
        [43, 2],
        [48, 3],
        [52, 1],
        [54, 2],
      ],
    });
  });

  it('sinaliza códigos que não podem ser impressos sem alterar o valor', () => {
    expect(encodeBarcode('')).toBeNull();
    expect(encodeBarcode('AÇÃO')).toBeNull();
  });
});
