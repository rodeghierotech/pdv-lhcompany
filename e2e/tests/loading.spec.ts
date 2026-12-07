import { expect, test } from '@playwright/test';
import { login } from './helpers.js';

test('produtos exibem skeleton enquanto a primeira consulta está pendente', async ({ page }) => {
  await login(page);
  let release = () => {};
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/products?*', async (route) => {
    await waiting;
    await route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 20 } });
  });

  try {
    await page.getByRole('link', { name: 'Produtos', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Produtos', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Vender', exact: true })).toBeVisible();
    await expect(page.getByText('Carregando resultados', { exact: true })).toBeAttached();
    await expect(page.getByText('Nenhum produto encontrado.')).toHaveCount(0);
  } finally {
    release();
  }

  await expect(page.getByText('Nenhum produto encontrado.')).toBeVisible();
  await expect(page.getByText('Carregando resultados', { exact: true })).toHaveCount(0);
});
