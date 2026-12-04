import type { Sequelize, Transaction } from 'sequelize';

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

// Upserts with an explicit id don't move the serial sequence; without this, later inserts
// without an id collide with the imported rows.
export async function advanceIdSequence(sequelize: Sequelize, table: string, transaction?: Transaction): Promise<void> {
  if (!IDENTIFIER.test(table)) throw new Error(`Invalid table name: ${table}`);
  await sequelize.query(
    `SELECT setval(s.seq, t.m)
       FROM (SELECT pg_get_serial_sequence('public.${table}', 'id') AS seq) s,
            (SELECT max(id) AS m FROM public.${table}) t
      WHERE s.seq IS NOT NULL AND t.m IS NOT NULL
        AND t.m > COALESCE(pg_sequence_last_value(s.seq::regclass), 0)`,
    { transaction },
  );
}
