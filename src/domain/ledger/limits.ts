/**
 * Hard cap for a single in-memory replay, matching ADR-012 and the Phase 1
 * architecture documentation. A request above the cap must fail explicitly
 * instead of loading and replaying an unbounded ledger.
 */
export const MAX_TRANSACTIONS_INLINE = 5000;
