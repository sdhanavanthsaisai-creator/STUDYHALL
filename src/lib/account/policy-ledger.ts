/**
 * Is this Supabase/Postgres error simply "the ledger table is not there yet"?
 *
 * `public.policy_acceptances` is created by
 * supabase/migrations/20260101120400_policy_acceptances.sql. Until that
 * migration runs on a deployment, every request that touches the table fails,
 * and the app is meant to fall back to user metadata rather than dead-end the
 * sign-in flow.
 *
 * The codes that mean exactly that:
 *   42P01    Postgres undefined_table. What a direct connection returns.
 *   PGRST205 PostgREST "Could not find the table … in the schema cache". What
 *            Supabase's REST layer actually returns for a missing table, and
 *            also for a table created after the schema cache was built.
 *
 * Only these two are treated as benign. Any other code (a missing GRANT, a
 * constraint violation, an invalid column) is a real problem and must surface.
 */
const MISSING_TABLE_CODES = new Set(['42P01', 'PGRST205']);

export function isMissingLedgerTable(code: string | null | undefined): boolean {
  return typeof code === 'string' && MISSING_TABLE_CODES.has(code);
}
