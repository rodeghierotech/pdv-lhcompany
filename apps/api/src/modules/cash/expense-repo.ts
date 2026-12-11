import type pg from 'pg';
import type { RecurringExpenseDTO } from '@pdv/shared';
import { many, maybeOne, one } from '../../db/pool.js';
import type { Db } from '../../db/pool.js';

export async function currentExpenseMonth(db: Db) {
  const { month } = await one<{ month: string }>(
    db,
    "select to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM') as month",
  );
  return month;
}

export function listExpenseMonth(db: Db, month: string) {
  return many<RecurringExpenseDTO>(
    db,
    `select e.id, e.description, e.amount_cents as "amountCents",
       to_char(least(period.month + (e.due_day - 1),
                     (period.month + interval '1 month - 1 day')::date), 'YYYY-MM-DD') as "dueDate",
       m.payment_method as "paymentMethod", m.id as "movementId"
     from recurring_expenses e
     cross join (select $1::date as month) period
     left join cash_movements m on m.recurring_expense_id = e.id and m.expense_month = period.month
       and not exists (select 1 from cash_movements r where r.reverses_movement_id = m.id)
     where e.start_month <= period.month
     order by "dueDate", e.description, e.id`,
    [`${month}-01`],
  );
}

export function lockExpenseSchedule(tx: pg.PoolClient, id: string) {
  return maybeOne<{ description: string; amount_cents: number; start_month: string }>(
    tx,
    "select description, amount_cents, to_char(start_month, 'YYYY-MM') as start_month from recurring_expenses where id = $1 for update",
    [id],
  );
}

export function lastExpensePayment(tx: pg.PoolClient, id: string, month: string) {
  return maybeOne<{ id: string; reversed: boolean }>(
    tx,
    `select m.id, exists (select 1 from cash_movements reversal where reversal.reverses_movement_id = m.id) as reversed
     from cash_movements m
     where m.recurring_expense_id = $1 and m.expense_month = $2::date
       and not exists (select 1 from cash_movements next_payment where next_payment.replaces_expense_movement_id = m.id)`,
    [id, `${month}-01`],
  );
}
