// The door in front of clips.hoopstats.my: a video is sent only to a browser that carries a signed-in
// person's pass. The pictures and the clip list stay public. The pass is the Firebase ID token the site
// keeps in the cookie hs_pass (assets/app4p_account.js); Google signs it, so there is no secret here.
// The files themselves come from the R2 bucket behind the same address: fetch(request) asks it.
const PROJECT = 'hoopstatsmy';
const KEYS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let keys = null, keysAt = 0;
async function googleKey(kid) {
  const age = Date.now() - keysAt;
  if (!keys || age > 3600e3 || (!keys[kid] && age > 60e3)) {
    const r = await fetch(KEYS_URL);
    if (!r.ok) throw new Error('keys ' + r.status);
    const next = {};
    for (const k of (await r.json()).keys) next[k.kid] = await crypto.subtle.importKey('jwk', k, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    keys = next;
    keysAt = Date.now();
  }
  return keys[kid];
}

const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const json = s => JSON.parse(new TextDecoder().decode(bytes(s)));

export async function signedIn(cookies) {
  const m = /(?:^|;\s*)hs_pass=([\w-]+)\.([\w-]+)\.([\w-]+)/.exec(cookies || '');
  if (!m) return false;
  const head = json(m[1]), body = json(m[2]);
  if (head.alg !== 'RS256' || body.aud !== PROJECT || body.iss !== 'https://securetoken.google.com/' + PROJECT) return false;
  if (!body.sub || !(body.exp > Date.now() / 1000)) return false;
  const key = await googleKey(head.kid);
  return !!key && crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, bytes(m[3]), new TextEncoder().encode(m[1] + '.' + m[2]));
}

export default {
  async fetch(request) {
    // Named the other way round on purpose: a video's address can be written with %-codes that the file
    // store decodes and a test for ".mp4" would miss.
    const open = /\.(jpg|json)$/i.test(new URL(request.url).pathname);
    if (!open && request.method !== 'HEAD' && request.method !== 'OPTIONS') {
      let ok = false;
      try { ok = await signedIn(request.headers.get('Cookie')); } catch (e) { console.error('pass check: ' + (e && e.message)); }
      if (!ok) return new Response('Sign in at https://hoopstats.my to watch this clip.', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
    }
    const res = await fetch(request);
    const headers = new Headers(res.headers);
    headers.set('X-Clips-Gate', '1');
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  },
};
