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

    const nowIso = now.toISOString();
    let claimed = false;
    try {
      // Claim this billing window before charging it: the update matches only while last_billed_at is
      // still what we read, so an overlapping run (or a retry) never charges the same hours twice.
      const { data: claim, error: claimErr } = await supabase
        .from("server_billing")
        .update({ last_billed_at: nowIso, updated_at: nowIso })
        .eq("server_id", row.server_id)
        .eq("last_billed_at", row.last_billed_at)
        .is("suspended_at", null)
        .select("server_id");
      if (claimErr) throw new Error(claimErr.message);
      if (!claim?.length) continue; // another run billed it
      claimed = true;

      // adjust_org_wallet locks the wallet row, refuses to go below zero (P0001) and writes the ledger
      // entry in the same statement, so a top-up landing at the same moment is never lost.
      const { error: chargeErr } = await supabase.rpc("adjust_org_wallet", {
        p_org_id: row.org_id,
        p_amount_cents: -chargeCents,
        p_kind: "hourly_charge",
        p_server_id: row.server_id,
        p_metadata: { elapsedHours },
      });

      if (!chargeErr) {
        results.push({ serverId: row.server_id, chargedCents: chargeCents, suspended: false });
        continue;
      }
      if (chargeErr.code !== "P0001") throw new Error(chargeErr.message);
      // From here the window is spent: a partial charge may land, and a failed stop is retried by
      // the next run (which bills from now), so the window is never handed back.
      claimed = false;

      // Not enough to cover the hours: take what is left (atomically too), then stop the server.
      const { data: wallet } = await supabase
        .from("org_wallets")
        .select("balance_cents")
        .eq("org_id", row.org_id)
        .maybeSingle();
      const left = Number(wallet?.balance_cents ?? 0);
      let taken = 0;
      if (left > 0) {
        const { error: partialErr } = await supabase.rpc("adjust_org_wallet", {
          p_org_id: row.org_id,
          p_amount_cents: -left,
          p_kind: "hourly_charge",
          p_server_id: row.server_id,
          p_metadata: { partial: true, elapsedHours, fullChargeCents: chargeCents },
        });
        // The balance moved in between (another charge): take nothing rather than guess.
        if (!partialErr) taken = left;
      }

      await stopServer(supabase, server.upcloud_uuid);

      await supabase.from("servers").update({ state: "stopped" }).eq("id", row.server_id);

      await supabase
        .from("server_billing")
        .update({ suspended_at: nowIso, updated_at: nowIso })
        .eq("server_id", row.server_id);

      results.push({ serverId: row.server_id, chargedCents: taken, suspended: true });
    } catch (e) {
      // Nothing was charged for this window: hand it back so the next run bills these hours.
      if (claimed) {
        await supabase
          .from("server_billing")
          .update({ last_billed_at: row.last_billed_at })
          .eq("server_id", row.server_id)
          .eq("last_billed_at", nowIso);
      }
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
