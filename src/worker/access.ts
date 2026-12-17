// Verifica del JWT di Cloudflare Access (difesa in profondità: Access protegge già /admin a livello edge).
import type { Env } from "./env";

interface Jwk extends JsonWebKey {
  kid: string;
}

let jwksCache: { keys: Jwk[]; at: number } | null = null;

function b64urlDecode(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

async function getKeys(teamDomain: string): Promise<Jwk[]> {
  if (jwksCache && Date.now() - jwksCache.at < 3600_000) return jwksCache.keys;
  const res = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`);
  const data = (await res.json()) as { keys: Jwk[] };
  jwksCache = { keys: data.keys, at: Date.now() };
  return data.keys;
}

export async function verifyAccess(req: Request, env: Env): Promise<string | null> {
  if (env.DEV_ADMIN_BYPASS === "1") return "dev@localhost";
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  const token = req.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return null;
  const [h, p, s] = token.split(".");
  if (!h || !p || !s) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(b64urlDecode(h))) as { kid: string; alg: string };
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(p))) as {
      aud: string | string[];
      exp: number;
      iss: string;
      email?: string;
    };
    if (header.alg !== "RS256") return null;
    const jwk = (await getKeys(env.ACCESS_TEAM_DOMAIN)).find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, [
      "verify",
    ]);
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      b64urlDecode(s),
      new TextEncoder().encode(`${h}.${p}`),
    );
    const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!valid || !aud.includes(env.ACCESS_AUD)) return null;
    if (payload.exp * 1000 < Date.now()) return null;
    if (payload.iss !== `https://${env.ACCESS_TEAM_DOMAIN}`) return null;
    return payload.email ?? "access-user";
  } catch {
    return null;
  }
}
