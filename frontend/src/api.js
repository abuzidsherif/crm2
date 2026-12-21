// Small wrapper around fetch for the PHP API. Sends the CSRF token on every change.
let csrf = '';
export const setCsrf = (t) => { csrf = t || ''; };

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    // Route goes in ?r= (not /index.php/route), which works on Nginx as well as Apache.
    const [route, query] = path.split('?');
    const url = 'api/index.php?r=' + encodeURIComponent(route) + (query ? '&' + query : '');
    res = await fetch(url, {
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

/** Upload files (multipart). fields: { owner, owner_id, title, doc_type }. */
export async function apiUpload(path, fields, files) {
  const fd = new FormData();
  Object.entries(fields).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') fd.append(k, v); });
  [...files].forEach((f) => fd.append(files.length > 1 ? 'file[]' : 'file', f));
  let res;
  try {
    res = await fetch('api/index.php?r=' + encodeURIComponent(path), { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrf }, body: fd });
  } catch {
    throw new Error('Could not reach the server. Check your connection.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (res.status === 413) throw new Error('The file is too large for this server.');
  if (!res.ok) throw new Error(data?.error || `Upload failed (${res.status}).`);
  return data;
}

export const fileUrl = (id, inline) => 'api/index.php?r=' + encodeURIComponent('documents/' + id + '/download') + (inline ? '&inline=1' : '');
