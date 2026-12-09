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

function unsignedFor(address) {
  // Pays 2 ADA back to the connected address from a made-up input. It is never submitted.
  return Serialization.Transaction.fromCore({
    id: Cardano.TransactionId("ef".repeat(32)),
    body: {
      inputs: [{ txId: Cardano.TransactionId("cd".repeat(32)), index: 0 }],
      outputs: [
        {
          address: Cardano.PaymentAddress(address),
          value: { coins: 2000000n },
        },
      ],
      fee: 170000n,
    },
    witness: { signatures: new Map() },
    isValid: true,
  }).toCbor();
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
      rs.end(unsignedFor(url.searchParams.get("address")));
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
    rs.end(String(e));
  }
}).listen(3001, () => console.log("http://localhost:3001"));
