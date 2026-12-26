// Alerts for phones whose app is closed, sent through Firebase Cloud
// Messaging. Everything about talking to Google is in this file.
const crypto = require('crypto');

const LOGIN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const RENEW_BEFORE_MS = 5 * 60 * 1000;

/** The account as Firebase gives it, or null if it can't be used. */
function readAccount(text) {
  try {
    const { project_id: project, client_email: email, private_key: pem } = JSON.parse(text);
    if (!project || !email) throw new Error('incomplete');
    return { project, email, key: crypto.createPrivateKey(pem) };
  } catch {
    // The reason may quote what was given, which is a secret.
    console.error('[orbit] FIREBASE_SERVICE_ACCOUNT não é uma credencial válida: celulares não serão avisados.');
    return null;
  }
}

/** @param serviceAccount the JSON that Firebase gives, as text; without it nothing is sent */
function createPush({ serviceAccount, fetch = globalThis.fetch, now = Date.now, timeoutMs = 5000 } = {}) {
  const account = serviceAccount ? readAccount(serviceAccount) : null;
  let login = null; // { token: Promise<string>, until }

  const post = (url, options) => fetch(url, { method: 'POST', signal: AbortSignal.timeout(timeoutMs), ...options });

  async function askForToken() {
    const issued = Math.floor(now() / 1000);
    const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const claims = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
      iss: account.email, scope: SCOPE, aud: LOGIN_URL, iat: issued, exp: issued + 3600,
    })}`;
    const signature = crypto.sign('RSA-SHA256', Buffer.from(claims), account.key).toString('base64url');
    const res = await post(LOGIN_URL, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${claims}.${signature}`,
      }).toString(),
    });
    if (!res.ok) throw new Error(`login recusado (${res.status})`);
    return (await res.json()).access_token;
  }

  function getToken() {
    if (!login || now() > login.until) {
      const mine = { token: askForToken(), until: now() + 3600 * 1000 - RENEW_BEFORE_MS };
      mine.token.catch(() => { if (login === mine) login = null; });
      login = mine;
    }
    return login.token;
  }

  /** 'delivered' to Google, 'gone' if the app is no longer on that phone. */
  async function sendOne(id, data, ttlSeconds) {
    try {
      const token = await getToken();
      const res = await post(`https://fcm.googleapis.com/v1/projects/${account.project}/messages:send`, {
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: { fid: id, data, android: { priority: 'high', ttl: `${ttlSeconds}s` } } }),
      });
      if (res.ok) return 'delivered';
      const { error } = await res.json().catch(() => ({}));
      if (error?.details?.some((detail) => detail.errorCode === 'UNREGISTERED')) return 'gone';
      if (res.status === 401) login = null;
      throw new Error(`o Firebase respondeu ${res.status} ${error?.status || ''}`);
    } catch (err) {
      console.error('[orbit] Aviso não enviado:', err.message);
      return 'failed';
    }
  }

  return {
    enabled: !!account,
    /** @param data what the app gets: only texts */
    async send(ids, data, { ttlSeconds }) {
      if (!account) return { delivered: [], gone: [] };
      const results = await Promise.all(ids.map((id) => sendOne(id, data, ttlSeconds)));
      const which = (result) => ids.filter((_, i) => results[i] === result);
      return { delivered: which('delivered'), gone: which('gone') };
    },
  };
}

module.exports = { createPush };
