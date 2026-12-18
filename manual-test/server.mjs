// Serves the built page and the checks: a real signIn challenge + verify from
// @andamio/issuer-server, and an unsigned/signed transaction comparison.
import { createServer } from "node:http";
import { readFileSync, existsSync, appendFileSync } from "node:fs";
import { join, extname } from "node:path";
import { createRequire } from "node:module";
import { signIn } from "@andamio/issuer-server";

const [, , repo, socialProjectId, logFile] = process.argv;
const req = createRequire(join(repo, "package.json"));
const { Serialization, Cardano } = req("@meshsdk/core-cst");
let issued;
const dist = join(import.meta.dirname, "dist");
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
};
const log = (o) =>
  appendFileSync(
    logFile,
    JSON.stringify({ t: new Date().toISOString(), ...o }) + "\n",
  );

const FEE = 200000n;
const MIN_CHANGE = 1000000n;

// Spends the address's largest preprod UTxO back to the same address, with its
// tokens. Koios's public preprod API needs no key. The transaction is never
// submitted, so the fixed fee only has to make it look real to the wallet.
async function unsignedFor(address) {
  const res = await fetch("https://preprod.koios.rest/api/v1/address_utxos", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ _addresses: [address], _extended: true }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Koios address_utxos: HTTP ${res.status}`);
  const utxos = await res.json();
  if (utxos.length === 0)
    return {
      error: `${address} has no UTxO on preprod. Fund it from the testnet faucet and try again.`,
    };
  const utxo = utxos.reduce((a, b) =>
    BigInt(b.value) > BigInt(a.value) ? b : a,
  );
  const coins = BigInt(utxo.value) - FEE;
  if (coins < MIN_CHANGE)
    return {
      error: `The largest UTxO at ${address} holds ${utxo.value} lovelace; it needs at least ${FEE + MIN_CHANGE}. Fund the address from the testnet faucet.`,
    };
  const assets = new Map(
    (utxo.asset_list ?? []).map((a) => [
      Cardano.AssetId(a.policy_id + a.asset_name),
      BigInt(a.quantity),
    ]),
  );
  const cbor = Serialization.Transaction.fromCore({
    id: Cardano.TransactionId("ef".repeat(32)),
    body: {
      inputs: [
        { txId: Cardano.TransactionId(utxo.tx_hash), index: utxo.tx_index },
      ],
      outputs: [
        {
          address: Cardano.PaymentAddress(address),
          value: assets.size ? { coins, assets } : { coins },
        },
      ],
      fee: FEE,
    },
    witness: { signatures: new Map() },
    isValid: true,
  }).toCbor();
  return { cbor };
}

const body = async (rq) => {
  let s = "";
  for await (const c of rq) s += c;
  return JSON.parse(s || "{}");
};
const json = (rs, o) => {
  rs.writeHead(200, { "content-type": "application/json" });
  rs.end(JSON.stringify(o));
};

createServer(async (rq, rs) => {
  const url = new URL(rq.url, "http://localhost");
  try {
    if (url.pathname === "/api/config") return json(rs, { socialProjectId });
    if (url.pathname === "/api/challenge") {
      issued = signIn.challenge({ domain: "localhost" });
      log({ step: "challenge", nonce: issued.nonce });
      return json(rs, issued);
    }
    if (url.pathname === "/api/verify") {
      const { proof } = await body(rq);
      const used = issued;
      issued = undefined;
      const verdict = used
        ? signIn.verify(proof, used, { network: "preprod" })
        : { ok: false, reason: "no challenge" };
      log({ step: "verify", proof, verdict });
      return json(rs, verdict);
    }
    if (url.pathname === "/api/unsigned") {
      const { cbor, error } = await unsignedFor(
        url.searchParams.get("address"),
      );
      log({ step: "unsigned", ...(error ? { error } : {}) });
      rs.writeHead(error ? 409 : 200, { "content-type": "text/plain" });
      rs.end(cbor ?? error);
      return;
    }
    if (url.pathname === "/api/check-signed") {
      const { unsigned, signed } = await body(rq);
      const u = Serialization.Transaction.fromCbor(unsigned),
        s = Serialization.Transaction.fromCbor(signed);
      const vkeys = s.witnessSet().vkeys()?.toCore() ?? [];
      const result = {
        bodyUnchanged:
          u.body().toCbor() === s.body().toCbor() &&
          signed.includes(u.body().toCbor()),
        vkeyWitnesses: vkeys.length,
        vkeys: vkeys.map(([k]) => k),
      };
      log({ step: "check-signed", ...result });
      return json(rs, result);
    }
    if (url.pathname === "/api/log") {
      log({ step: "page", ...(await body(rq)) });
      return json(rs, {});
    }
    let p = join(dist, url.pathname);
    if (!existsSync(p) || url.pathname === "/") p = join(dist, "index.html");
    rs.writeHead(200, {
      "content-type": types[extname(p)] ?? "application/octet-stream",
    });
    rs.end(readFileSync(p));
  } catch (e) {
    log({ step: "server-error", error: String(e?.stack ?? e) });
    rs.writeHead(500);
    rs.end("Server error: see the server log.");
  }
}).listen(3001, "127.0.0.1", () => console.log("http://localhost:3001"));
