-- A wallet top-up can be credited once, enforced by the database too.
--
-- The PalPluss webhook now claims a top-up (pending -> success) before it credits
-- (apps/web/lib/topup-settlement.ts). This index is the backstop: a second ledger entry for the same
-- top-up fails, and because adjust_org_wallet updates the balance and writes the ledger in one
-- statement, the balance change is rolled back with it.

create unique index if not exists wallet_ledger_entries_topup_once
  on public.wallet_ledger_entries ((metadata ->> 'topupId'))
  where kind = 'topup' and metadata ? 'topupId';
