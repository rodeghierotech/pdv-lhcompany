import type pg from 'pg';
import type {
  CustomerCreateInput,
  CustomerDTO,
  CustomerListQuery,
  CustomerUpdateInput,
  Paginated,
} from '@pdv/shared';
import { many, maybeOne, one, withTransaction } from '../../db/pool.js';
import type { Db } from '../../db/pool.js';
import { AppError, errors, PG, pgConstraint, pgErrorCode } from '../../shared/errors.js';
import { escapeLike } from '../../shared/validate.js';
import { recordAudit } from '../audit/service.js';

interface CustomerRow {
  id: string;
  name: string;
  document: string | null;
  phone: string | null;
  birth_date: string | null;
  credit_limit_cents: number | null;
  active: boolean;
  debt_cents: number;
  overdue_cents: number;
}

const CUSTOMER_SELECT = `
  select c.id, c.name, c.document, c.phone, c.credit_limit_cents, c.active,
         to_char(c.birth_date, 'YYYY-MM-DD') as birth_date,
         coalesce((
           select sum(ss.balance_cents) from sale_summary ss
           join sales s on s.id = ss.sale_id where s.customer_id = c.id
         ), 0)::int as debt_cents,
         coalesce((
           select sum(ss.balance_cents) from sale_summary ss
           join sales s on s.id = ss.sale_id
           where s.customer_id = c.id and s.due_date is not null
             and s.due_date < (now() at time zone 'America/Sao_Paulo')::date
         ), 0)::int as overdue_cents
  from customers c`;

const toDTO = (c: CustomerRow): CustomerDTO => ({
  id: c.id,
  name: c.name,
  document: c.document,
  phone: c.phone,
  birthDate: c.birth_date,
  creditLimitCents: c.credit_limit_cents,
  active: c.active,
  debtCents: c.debt_cents,
  overdueCents: c.overdue_cents,
});

async function validateBirthDate(db: Db, birthDate: string | null | undefined): Promise<void> {
  if (!birthDate) return;
  const { valid } = await one<{ valid: boolean }>(
    db,
    "select $1::date <= (now() at time zone 'America/Sao_Paulo')::date as valid",
    [birthDate],
  );
  if (!valid) throw errors.validation('A data de nascimento deve ser hoje ou anterior');
}

/** Saldo devedor atual do cliente: soma dos saldos em aberto das vendas não canceladas. */
export async function customerDebt(db: Db, customerId: string): Promise<number> {
  const row = await one<{ debt: number }>(
    db,
    `select coalesce(sum(ss.balance_cents), 0)::int as debt
     from sale_summary ss join sales s on s.id = ss.sale_id
     where s.customer_id = $1`,
    [customerId],
  );
  return row.debt;
}

function translateCustomerError(err: unknown): never {
  if (err instanceof AppError) throw err;
  if (pgErrorCode(err) === PG.uniqueViolation && pgConstraint(err) === 'customers_document_uq') {
    throw errors.conflict('DOCUMENT_IN_USE', 'Já existe um cliente com este documento');
  }
  throw err;
}

export async function getCustomer(db: Db, id: string): Promise<CustomerDTO> {
  const row = await maybeOne<CustomerRow>(db, `${CUSTOMER_SELECT} where c.id = $1`, [id]);
  if (!row) throw errors.notFound('Cliente');
  return toDTO(row);
}

export function listTodaysBirthdays(db: Db): Promise<Pick<CustomerDTO, 'id' | 'name'>[]> {
  return many(
    db,
    `select id, name from customers
     where active and to_char(birth_date, 'MM-DD') =
       to_char(now() at time zone 'America/Sao_Paulo', 'MM-DD')
     order by name, id`,
  );
}

export async function listCustomers(
  pool: pg.Pool,
  query: CustomerListQuery,
): Promise<Paginated<CustomerDTO>> {
  const params: unknown[] = [];
  let where = '';
  if (query.q) {
    params.push(`%${escapeLike(query.q)}%`, query.q.replace(/\D/g, ''));
    where = `where (c.name ilike $1 or c.phone ilike $1 or (length($2) > 0 and c.document = $2))`;
  }
  const total = Number(
    (await one<{ count: string }>(pool, `select count(*) from customers c ${where}`, params)).count,
  );
  params.push(query.pageSize, (query.page - 1) * query.pageSize);
  const rows = await many<CustomerRow>(
    pool,
    `${CUSTOMER_SELECT} ${where} order by lower(c.name), c.id
     limit $${params.length - 1} offset $${params.length}`,
    params,
  );
  return { items: rows.map(toDTO), page: query.page, pageSize: query.pageSize, total };
}

export async function createCustomer(
  pool: pg.Pool,
  input: CustomerCreateInput,
  actorId: string,
): Promise<CustomerDTO> {
  try {
    return await withTransaction(pool, async (tx) => {
      await validateBirthDate(tx, input.birthDate);
      const created = await one<{ id: string }>(
        tx,
        `insert into customers (name, document, phone, credit_limit_cents, birth_date)
         values ($1, $2, $3, $4, $5) returning id`,
        [
          input.name,
          input.document ?? null,
          input.phone ?? null,
          input.creditLimitCents ?? null,
          input.birthDate ?? null,
        ],
      );
      await recordAudit(tx, {
        actorId,
        action: 'customer.create',
        entity: 'customer',
        entityId: created.id,
        payload: { name: input.name, creditLimitCents: input.creditLimitCents ?? null },
      });
      return getCustomer(tx, created.id);
    });
  } catch (err) {
    return translateCustomerError(err);
  }
}

export async function updateCustomer(
  pool: pg.Pool,
  id: string,
  input: CustomerUpdateInput,
  actorId: string,
): Promise<CustomerDTO> {
  const columns: Record<string, string> = {
    name: 'name',
    document: 'document',
    phone: 'phone',
    birthDate: 'birth_date',
    creditLimitCents: 'credit_limit_cents',
    active: 'active',
  };
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const [key, column] of Object.entries(columns)) {
    if (!(key in input)) continue;
    params.push((input as Record<string, unknown>)[key]);
    sets.push(`${column} = $${params.length}`);
  }
  params.push(id);
  try {
    return await withTransaction(pool, async (tx) => {
      const { birthDate, ...auditPayload } = input;
      await validateBirthDate(tx, birthDate);
      const res = await tx.query(
        `update customers set ${sets.join(', ')} where id = $${params.length}`,
        params,
      );
      if (res.rowCount === 0) throw errors.notFound('Cliente');
      await recordAudit(tx, {
        actorId,
        action: 'customer.update',
        entity: 'customer',
        entityId: id,
        payload: {
          ...auditPayload,
          ...(birthDate !== undefined ? { birthDateUpdated: true } : {}),
        },
      });
      return getCustomer(tx, id);
    });
  } catch (err) {
    return translateCustomerError(err);
  }
}
