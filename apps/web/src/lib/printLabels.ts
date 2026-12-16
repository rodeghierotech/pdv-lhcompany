import { formatBRL } from '@pdv/shared';
import { encodeBarcode } from './barcode';

export interface LabelJob {
  product: string;
  detail: string;
  priceCents: number;
  barcode: string;
  copies: number;
}

export type LabelLayout = 'sheet' | 'roll' | 'roll-rotated';

export function parseLabelLayout(value: string): LabelLayout {
  return value === 'roll' || value === 'roll-rotated' ? value : 'sheet';
}

const sheetColumns = 3;
const sheetRows = 8;
const rollColumns = 2;
const rollLabelWidthMm = 50;
const rollLabelHeightMm = 30;
const rollInsetMm = 1;
const rollWidthMm = rollColumns * rollLabelWidthMm;

export function paginateLabels<T>(labels: T[], layout: LabelLayout): T[][] {
  const perPage = layout === 'sheet' ? sheetColumns * sheetRows : rollColumns;
  const pages: T[][] = [];
  for (let start = 0; start < labels.length; start += perPage) {
    pages.push(labels.slice(start, start + perPage));
  }
  return pages;
}

const documentTemplate = (layout: LabelLayout) => {
  const rollSize =
    layout === 'roll-rotated'
      ? `${rollLabelHeightMm}mm ${rollWidthMm}mm`
      : `${rollWidthMm}mm ${rollLabelHeightMm}mm`;
  const pageStyle =
    layout === 'sheet' ? 'size: A4 portrait; margin: 8mm;' : `size: ${rollSize}; margin: 0;`;
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Etiquetas de produtos</title>
<style>
  @page { ${pageStyle} }
  body { margin: 0; font: 9pt Arial, sans-serif; color: #000; }
  section { break-inside: avoid; }
  section + section { break-before: page; }
  .sheet { display: grid; grid-template-columns: repeat(${sheetColumns}, 60mm);
    grid-auto-rows: 30mm; gap: 2mm; }
  .roll { display: grid; width: ${rollWidthMm}mm;
    height: ${rollLabelHeightMm}mm; grid-template-columns: repeat(${rollColumns}, ${rollLabelWidthMm}mm);
    grid-template-rows: ${rollLabelHeightMm}mm; }
  .roll article { display: flex; flex-direction: column; justify-content: safe center;
    height: 100%; padding: 3mm ${rollInsetMm}mm ${rollInsetMm}mm; }
  .roll article > * { flex-shrink: 0; }
  .roll-rotated { position: relative; overflow: hidden;
    width: ${rollLabelHeightMm}mm; height: ${rollWidthMm}mm; }
  .roll-rotated > .roll { position: absolute; top: 0; left: ${rollLabelHeightMm}mm;
    transform-origin: top left; transform: rotate(90deg); }
  article { box-sizing: border-box; width: 100%; padding: 1.5mm;
    text-align: center; break-inside: avoid; }
  strong, .detail { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .price { display: block; margin-top: 0.5mm; font-size: 11pt; font-weight: 700; line-height: 1; }
  svg { display: block; width: 100%; max-width: var(--barcode-width);
    height: 8mm; margin: 0.5mm auto 0; }
  code { font-size: 8pt; overflow-wrap: anywhere; }
</style></head><body></body></html>`;
};

/** Abre a impressão nativa com etiquetas paginadas conforme a mídia. */
export function printLabels(jobs: LabelJob[], layout: LabelLayout, onError: () => void) {
  const printId = 'product-label-print-frame';
  document.getElementById(printId)?.remove();
  const frame = document.createElement('iframe');
  frame.id = printId;
  frame.title = 'Documento para impressão de etiquetas';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;pointer-events:none';
  frame.srcdoc = documentTemplate(layout);
  frame.onload = () => {
    const target = frame.contentWindow;
    const doc = frame.contentDocument;
    if (!target || !doc) {
      frame.remove();
      onError();
      return;
    }

    const labels: Node[] = [];
    for (const { product, detail, priceCents, barcode, copies } of jobs) {
      const encoding = encodeBarcode(barcode);
      if (!encoding) {
        frame.remove();
        onError();
        return;
      }
      const article = doc.createElement('article');
      const title = doc.createElement('strong');
      title.textContent = product;
      const meta = doc.createElement('span');
      meta.className = 'detail';
      meta.textContent = detail;
      const price = doc.createElement('strong');
      price.className = 'price';
      price.textContent = formatBRL(priceCents);
      const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', `0 0 ${encoding.width} 1`);
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.style.setProperty('--barcode-width', `${encoding.width * 0.33}mm`);
      const bars = doc.createElementNS(svg.namespaceURI, 'path');
      bars.setAttribute(
        'd',
        encoding.bars.map(([x, width]) => `M${x},0h${width}v1h-${width}z`).join(' '),
      );
      svg.append(bars);
      const text = doc.createElement('code');
      text.textContent = barcode;
      article.append(title, meta, price, svg, text);
      for (let copy = 0; copy < copies; copy++) labels.push(article.cloneNode(true));
    }

    for (const page of paginateLabels(labels, layout)) {
      const section = doc.createElement('section');
      section.className = layout;
      if (layout === 'roll-rotated') {
        const row = doc.createElement('div');
        row.className = 'roll';
        row.append(...page);
        section.append(row);
      } else {
        section.append(...page);
      }
      doc.body.append(section);
    }

    target.addEventListener('afterprint', () => frame.remove(), { once: true });
    try {
      target.print();
    } catch {
      frame.remove();
      onError();
    }
  };
  document.body.append(frame);
}
