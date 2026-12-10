import {
  SignerError,
  createBrowserWalletSigner,
  createSocialSigner,
} from "@andamio/issuer-browser";

const $ = (id) => document.getElementById(id);
const cfg = await (await fetch("/api/config")).json();

async function report(step, payload) {
  const line = `${new Date().toISOString().slice(11, 19)} ${step}: ${JSON.stringify(payload)}`;
  $("log").textContent = line + "\n" + $("log").textContent;
  await fetch("/api/log", {
    method: "POST",
    body: JSON.stringify({ step, payload }),
  });
}
function errorOf(e) {
  return e instanceof SignerError
    ? { signerError: e.code, cause: String(e.cause?.message ?? e.cause ?? "") }
    : { error: String(e?.message ?? e) };
}
async function post(path, body) {
  return (
    await fetch(path, { method: "POST", body: JSON.stringify(body) })
  ).json();
}

function wire(prefix, make) {
  let signer;
  let address;
  const step = (name, fn) =>
    $(`${prefix}-${name}`).addEventListener("click", async () => {
      try {
        await fn();
      } catch (e) {
        await report(`${prefix} ${name}`, errorOf(e));
      }
    });
  step("connect", async () => {
    // The connected address becomes the session address sign() checks.
    const probe = make(undefined);
    ({ address } = await probe.connect());
    signer = make(address);
    await signer.connect();
    await report(`${prefix} connect`, { address });
  });
  step("signin", async () => {
    const challenge = await (await fetch("/api/challenge")).json();
    const proof = await signer.signIn(challenge.nonce);
    const verdict = await post("/api/verify", { proof });
    await report(`${prefix} signIn`, { proof, verdict });
  });
  const sign = async (name) => {
    const res = await fetch(
      `/api/unsigned?address=${encodeURIComponent(address)}`,
    );
    const unsigned = await res.text();
    if (!res.ok) throw new Error(unsigned);
    const signed = await signer.sign(unsigned);
    const check = await post("/api/check-signed", { unsigned, signed });
    await report(`${prefix} ${name}`, check);
  };
  step("sign", () => sign("sign"));
  step("cancel", () => sign("cancel (expect declined)"));
}

// Two clicks for social: connect opens the window, each later step opens its own.
// Social reconnects open the window twice (probe + signer); approve both.
wire("s", (address) =>
  createSocialSigner({
    network: "preprod",
    socialProjectId: cfg.socialProjectId,
    address,
  }),
);
const wallets = Object.keys(window.cardano ?? {}).filter(
  (k) => typeof window.cardano[k]?.enable === "function",
);
$("w-id").innerHTML =
  wallets.map((w) => `<option>${w}</option>`).join("") ||
  "<option>none found</option>";
wire("w", (address) =>
  createBrowserWalletSigner({
    network: "preprod",
    walletId: $("w-id").value,
    address,
  }),
);
report("page", { wallets, origin: location.origin });
