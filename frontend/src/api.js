// Small wrapper around fetch for the PHP API. Sends the CSRF token on every change.
let csrf = '';
export const setCsrf = (t) => { csrf = t || ''; };

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch('api/index.php/' + path, {
      method,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('Could not reach the server. Check your connection.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty or non-JSON reply */ }
  if (res.status === 401 && path !== 'login') window.dispatchEvent(new Event('crm:signedout'));
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status}).`);
    err.status = res.status;
    throw err;
  }
  return data;
}
