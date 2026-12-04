import { expect, test } from '@playwright/test';
import { login } from './helpers.js';

test('cadastros abrem em modal e o estorno de estoque pede confirmação', async ({ page }) => {
  await login(page);
  await page.goto('/produtos');
  const sku = `MODAL-${Date.now()}`;
  const name = `Produto ${sku}`;
  const search = page.getByRole('textbox', { name: 'Buscar produtos' });
  const trigger = page.getByRole('button', { name: 'Novo produto' });
  await search.fill(sku);
  await trigger.click();
  const product = page.getByRole('dialog', { name: 'Novo produto' });
  await expect(product.getByLabel('Nome *')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(product).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(search).toHaveValue(sku);

  await trigger.click();
  await product.getByLabel('Nome *').fill(name);
  await product.getByLabel('SKU *').fill(sku);
  await product.getByLabel('Preço (R$) *').fill('25,00');
  await product.getByLabel('Estoque inicial').fill('2');
  await product.getByRole('button', { name: 'Cadastrar produto' }).click();
  await page.waitForURL(/\/produtos\/(?!novo)[^/]+$/);
  await page.getByRole('button', { name: `Histórico ${sku}` }).click();
  const history = page.getByRole('dialog', { name: 'Histórico de movimentações' });
  await history.getByRole('button', { name: 'Estornar', exact: true }).click();
  const reversal = page.getByRole('dialog', { name: 'Estornar movimentação' });
  await reversal.getByRole('button', { name: 'Confirmar estorno' }).click();
  await expect(reversal).toBeHidden();
  await expect(history.getByText('Estornada', { exact: true })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/clientes');
  await page.getByRole('button', { name: 'Novo cliente' }).click();
  const customer = page.getByRole('dialog', { name: 'Novo cliente' });
  const customerName = `Cliente ${sku}`;
  await customer.getByLabel('Nome *').fill(customerName);
  await customer.getByRole('button', { name: 'Salvar' }).click();
  await expect(customer).toBeHidden();
  await page.getByRole('textbox', { name: 'Buscar cliente' }).fill(customerName);
  await expect(page.getByRole('link', { name: customerName })).toBeVisible();
});

test('configurações edita o limite do perfil em modal', async ({ page }) => {
  await login(page);
  await page.goto('/configuracoes');
  const edit = page.getByRole('button', { name: 'Editar limite de Vendedor' });
  await edit.click();
  const limit = page.getByRole('dialog', { name: /Limite de desconto.*Vendedor/ });
  const input = limit.getByLabel('Desconto máximo (%)');
  const previous = await input.inputValue();
  const next = previous === '7,5' ? '6,5' : '7,5';
  await input.fill(next);
  await limit.getByRole('button', { name: 'Salvar' }).click();
  await expect(limit).toBeHidden();
  await expect(page.getByText(`${next}%`, { exact: true })).toBeVisible();

  await edit.click();
  await input.fill(previous);
  await limit.getByRole('button', { name: 'Salvar' }).click();
  await expect(limit).toBeHidden();
});
