// Genio a quadretti: verifica e conferma degli acquisti fatti con Google Play.
// Non conserva nulla. Riceve il codice del prodotto e lo scontrino di Google (purchase token),
// chiede a Google se l'acquisto è valido e lo conferma: senza conferma entro tre giorni Google lo rimborsa.
//
// Segreti da impostare nel progetto (Edge Functions > Secrets):
//   GOOGLE_SERVICE_ACCOUNT_JSON  il file .json della chiave dell'account di servizio, tutto intero
//   ANDROID_PACKAGE              facoltativo, se diverso da com.nyumbamalaika.genio
//   ALLOWED_ORIGINS              facoltativo, indirizzi del gioco separati da virgola
const PRODOTTI = ["genio_completo", "fratello_2", "fratello_3", "fratello_4"];
const ABBONAMENTI = ["genitori_mensile"];
const API = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/";
const ORIGINI = "https://genio.nyumbamalaika.com,https://www.nyumbamalaika.com,https://nyumbamalaika.com,https://marco-kear.github.io";
let cache = { email: "", token: "", exp: 0 };

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlStr = (s) => b64url(new TextEncoder().encode(s));

// Token di accesso di Google per l'account di servizio (dura un'ora, tenuto in memoria).
async function googleToken(sa, fetchImpl, now) {
  if (cache.token && cache.email === sa.client_email && cache.exp - 60 > now) return cache.token;
  const head = b64urlStr(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64urlStr(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/androidpublisher", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const pem = String(sa.private_key).replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(head + "." + claim));
  const r = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + head + "." + claim + "." + b64url(sig),
  });
  if (!r.ok) throw new Error("accesso a Google rifiutato");
  const j = await r.json();
  cache = { email: sa.client_email, token: j.access_token, exp: now + (j.expires_in || 3600) };
  return cache.token;
}

export async function handle(req, env, fetchImpl = fetch) {
  const allowed = String(env.ALLOWED_ORIGINS || ORIGINI).split(",").map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.get("origin") || "";
  const okOrigin = allowed.includes(origin);
  const cors = {
    "Access-Control-Allow-Origin": okOrigin ? origin : allowed[0],
    "Access-Control-Allow-Headers": "content-type, authorization, apikey",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  const out = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return out(405, { ok: false, reason: "metodo non ammesso" });
  if (!okOrigin) return out(403, { ok: false, reason: "origine non ammessa" });

  let body = null;
  try { body = await req.json(); } catch (_e) { body = null; }
  const sku = String((body && body.sku) || ""), token = String((body && body.token) || "");
  const isSub = ABBONAMENTI.includes(sku);
  if (!(isSub || PRODOTTI.includes(sku)) || !/^[\x21-\x7e]{16,2000}$/.test(token)) return out(400, { ok: false, reason: "richiesta non valida" });

  let sa = null;
  try { sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON || ""); } catch (_e) { sa = null; }
  if (!sa || !sa.client_email || !sa.private_key) return out(503, { ok: false, reason: "server non ancora collegato a Google Play" });
  const base = API + encodeURIComponent(env.ANDROID_PACKAGE || "com.nyumbamalaika.genio") + "/purchases/";
  const tk = encodeURIComponent(token);

  try {
    const H = { Authorization: "Bearer " + (await googleToken(sa, fetchImpl, Math.floor(Date.now() / 1000))) };
    const conferma = (url) => fetchImpl(url, { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: "{}" });
    const r = await fetchImpl(base + (isSub ? "subscriptionsv2/tokens/" + tk : "products/" + sku + "/tokens/" + tk), { headers: H });
    if (!r.ok) return [400, 404, 410].includes(r.status) ? out(402, { ok: false, reason: "acquisto non trovato" }) : out(502, { ok: false, reason: "Google non risponde" });
    const p = await r.json();
    if (isSub) {
      const attivo = ["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD"].includes(p.subscriptionState) && (p.lineItems || []).some((l) => l.productId === sku);
      if (!attivo) return out(402, { ok: false, reason: "abbonamento non attivo" });
      if (p.acknowledgementState !== "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED" && !(await conferma(base + "subscriptions/" + sku + "/tokens/" + tk + ":acknowledge")).ok) return out(502, { ok: false, reason: "conferma non riuscita" });
      return out(200, { ok: true });
    }
    const stato = p.purchaseState || 0; // 0 pagato, 1 annullato, 2 in attesa di pagamento
    if (stato !== 0) return out(402, { ok: false, reason: stato === 2 ? "pagamento in attesa" : "acquisto annullato" });
    if ((p.acknowledgementState || 0) !== 1 && !(await conferma(base + "products/" + sku + "/tokens/" + tk + ":acknowledge")).ok) return out(502, { ok: false, reason: "conferma non riuscita" });
    return out(200, { ok: true });
  } catch (_e) {
    return out(502, { ok: false, reason: "verifica non riuscita" });
  }
}

if (typeof Deno !== "undefined") Deno.serve((req) => handle(req, Deno.env.toObject()));
