/** Server-only. Never import into the Mini App. Supabase supplies its own keys. */
import { timingSafeEqual } from "node:crypto";
export function env(name) {
  return globalThis.Deno?.env?.get(name) ?? globalThis.process?.env?.[name] ?? "";
}
const encoder = new TextEncoder();
export async function constantEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const x = encoder.encode(a), y = encoder.encode(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export async function readJson(request, maxBytes = 16384) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) throw new Error("NOT_JSON");
  if (Number(request.headers.get("content-length")) > maxBytes || !request.body) throw new Error("BAD_BODY");
  const reader = request.body.getReader(), chunks = []; let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new Error("TOO_LARGE"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let off = 0;
  for (const chunk of chunks) { bytes.set(chunk, off); off += chunk.length; }
  const data = JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(bytes));
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("BAD_JSON");
  return data;
}
export async function rpc(name, params) {
  if (!["iskrik_action","iskrik_chat","iskrik_claim_reminders","iskrik_inline_card","iskrik_inline_spark"].includes(name)) throw new Error("UNKNOWN_RPC");
  const base = env("SUPABASE_URL").replace(/\/+$/, "");
  let key = ""; const keySet = env("SUPABASE_SECRET_KEYS");
  if (keySet) key = JSON.parse(keySet).default || "";
  const legacy = !key; key ||= env("SUPABASE_SERVICE_ROLE_KEY");
  if (!base || !key) throw new Error("DB_UNCONFIGURED");
  const headers = {"Content-Type":"application/json","apikey":key};
  if (legacy) headers.Authorization = "Bearer " + key;
  const r = await fetch(base + "/rest/v1/rpc/" + name, {method:"POST", headers, body:JSON.stringify(params), signal:AbortSignal.timeout(10000),redirect:"error"});
  if (!r.ok) throw new Error("DB_UNAVAILABLE"); // Never echo raw database/identity data.
  return await r.json();
}
export async function verifyInitData(raw, botToken, nowMillis=Date.now()) {
  if (!botToken || typeof raw !== "string" || !raw.length || raw.length > 12000) return null;
  try {
    const p = new URLSearchParams(raw), keys = [...p.keys()];
    if (new Set(keys).size !== keys.length) return null;
    const h = p.get("hash"), auth = p.get("auth_date");
    if (!/^[a-f0-9]{64}$/i.test(h||"") || !/^\d{1,12}$/.test(auth||"")) return null;
    const age = Math.floor(nowMillis / 1000) - Number(auth);
    if (age < -30 || age > 3600) return null;
    p.delete("hash"); p.sort();
    const pairs = [...p].map(([k,v])=>k+"="+v).join("\n");
    const alg = {name:"HMAC",hash:"SHA-256"};
    const derivation = await crypto.subtle.importKey("raw",encoder.encode("WebAppData"),alg,false,["sign"]);
    const secret = await crypto.subtle.sign("HMAC",derivation,encoder.encode(botToken));
    const key = await crypto.subtle.importKey("raw",secret,alg,false,["verify"]);
    const actual = Uint8Array.from(h.match(/../g), b=>parseInt(b,16));
    if (!await crypto.subtle.verify("HMAC",key,actual,encoder.encode(pairs))) return null;
    const user = JSON.parse(p.get("user")||"null");
    return user && !user.is_bot && Number.isSafeInteger(user.id) && user.id > 0 ? String(user.id) : null;
  } catch { return null; }
}
