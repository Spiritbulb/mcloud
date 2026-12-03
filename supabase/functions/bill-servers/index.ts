import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const UPCLOUD_BASE = "https://api.upcloud.com/1.3";

type Db = ReturnType<typeof createClient>;

// The UpCloud key lives in Vault (`UPCLOUD_API_KEY`) and is read through a
// service-role-only Postgres function; the function has no edge secret for it.
async function getUpcloudToken(supabase: Db) {
  const { data, error } = await supabase.rpc("get_upcloud_api_key");
  if (error) throw new Error(`Could not read UpCloud key from Vault: ${error.message}`);
  if (!data) throw new Error("UPCLOUD_API_KEY is not set in Vault");
  return data as string;
}

async function stopServer(supabase: Db, uuid: string, hard = false) {
  const res = await fetch(`${UPCLOUD_BASE}/server/${uuid}/stop`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await getUpcloudToken(supabase)}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      stop_server: { stop_type: hard ? "hard" : "soft", timeout: 60 },
    }),
  });

  const body = await res.json().catch(() => null);

  if (!res.ok) {
    const message = body?.error?.error_message ?? `UpCloud request failed (${res.status})`;
    const code = body?.error?.error_code;
    throw new Error(code ? `${code}: ${message}` : message);
  }

  return body?.server;
}

Deno.serve(async (req: Request) => {
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // The caller's bearer token is checked against the Vault secret
  // `bill_servers_cron_token` inside Postgres. Fails closed: a missing secret,
  // an empty token or an RPC error all return 401.
  const authHeader = req.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  const { data: authorised, error: authErr } = await supabase.rpc("check_bill_servers_token", { token });
  if (authErr || authorised !== true) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const now = new Date();

  const { data: billable, error } = await supabase
    .from("server_billing")
    .select("server_id, org_id, hourly_rate_cents, last_billed_at, suspended_at, servers!inner(id, upcloud_uuid, state, lifecycle)")
    .is("suspended_at", null)
    .eq("servers.state", "started")
    // Billing stops when the person presses Delete (lifecycle 'deleting'), not when UpCloud
    // confirms it. A server that vanished (lifecycle 'gone') is not billed either.
    .eq("servers.lifecycle", "active");

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  const results: Array<{ serverId: string; chargedCents: number; suspended: boolean; error?: string }> = [];

  for (const row of billable ?? []) {
    const server = Array.isArray(row.servers) ? row.servers[0] : row.servers;
    if (!server) continue;

    const lastBilledAt = new Date(row.last_billed_at);
    const elapsedHours = (now.getTime() - lastBilledAt.getTime()) / (1000 * 60 * 60);

    if (elapsedHours < 1 / 60) continue;

    const chargeCents = Math.round(row.hourly_rate_cents * elapsedHours);
    if (chargeCents <= 0) continue;

    try {
      const { data: wallet, error: walletErr } = await supabase
        .from("org_wallets")
        .select("balance_cents")
        .eq("org_id", row.org_id)
        .single();

      if (walletErr) throw new Error(walletErr.message);
      const balanceCents = wallet?.balance_cents ?? 0;

      if (balanceCents < chargeCents) {
        if (balanceCents > 0) {
          const newBalance = 0;
          const { error: updErr } = await supabase
            .from("org_wallets")
            .update({ balance_cents: newBalance, updated_at: now.toISOString() })
            .eq("org_id", row.org_id);
          if (updErr) throw new Error(updErr.message);

          const { error: ledgerErr } = await supabase.from("wallet_ledger_entries").insert({
            org_id: row.org_id,
            amount_cents: -balanceCents,
            balance_after_cents: newBalance,
            kind: "hourly_charge",
            server_id: row.server_id,
            metadata: { partial: true, elapsedHours, fullChargeCents: chargeCents },
          });
          if (ledgerErr) throw new Error(ledgerErr.message);
        }

        await stopServer(supabase, server.upcloud_uuid);

        await supabase.from("servers").update({ state: "stopped" }).eq("id", row.server_id);

        await supabase
          .from("server_billing")
          .update({ suspended_at: now.toISOString(), updated_at: now.toISOString() })
          .eq("server_id", row.server_id);

        results.push({ serverId: row.server_id, chargedCents: balanceCents, suspended: true });
        continue;
      }

      const newBalance = balanceCents - chargeCents;
      const { error: updErr } = await supabase
        .from("org_wallets")
        .update({ balance_cents: newBalance, updated_at: now.toISOString() })
        .eq("org_id", row.org_id);
      if (updErr) throw new Error(updErr.message);

      const { error: ledgerErr } = await supabase.from("wallet_ledger_entries").insert({
        org_id: row.org_id,
        amount_cents: -chargeCents,
        balance_after_cents: newBalance,
        kind: "hourly_charge",
        server_id: row.server_id,
        metadata: { elapsedHours },
      });
      if (ledgerErr) throw new Error(ledgerErr.message);

      const { error: billedErr } = await supabase
        .from("server_billing")
        .update({ last_billed_at: now.toISOString(), updated_at: now.toISOString() })
        .eq("server_id", row.server_id);
      if (billedErr) throw new Error(billedErr.message);

      results.push({ serverId: row.server_id, chargedCents: chargeCents, suspended: false });
    } catch (e) {
      results.push({
        serverId: row.server_id,
        chargedCents: 0,
        suspended: false,
        error: e instanceof Error ? e.message : "Unknown error",
      });
    }
  }

  return new Response(JSON.stringify({ processedCount: results.length, results }), {
    headers: { "Content-Type": "application/json" },
  });
});
