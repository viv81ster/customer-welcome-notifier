const CAPTURE_URL = 'https://aisenseapi.com/services/v1/webhook_capture';
const REQUEST_TIMEOUT_MS = 10000;

function timestamp(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/i.test(text)) return null;
  // Commerce timestamps without an explicit offset are interpreted consistently as UTC.
  const iso = text.replace(' ', 'T').replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const milliseconds = Date.parse(/[zZ]|[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${iso}Z`);
  return Number.isFinite(milliseconds) ? milliseconds : null;
}

function safeCustomerId(id) {
  return (typeof id === 'string' || typeof id === 'number') && /^\d+$/.test(String(id)) ? String(id) : 'unknown';
}

function emailDomain(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+$/.test(email)
    ? email.slice(email.lastIndexOf('@') + 1).toLowerCase()
    : 'unknown';
}

function captureUpdateUrl(value) {
  if (typeof value !== 'string') throw new Error('invalid_update_url');
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.hostname !== 'aisenseapi.com' || url.port || url.username || url.password || !url.pathname.startsWith('/services/v1/webhook_capture/')) {
    throw new Error('invalid_update_url');
  }
  return url.toString();
}

async function post(url, options) {
  const response = await fetch(url, {
    method: 'POST',
    ...options,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`http_${response.status}`);
  return response;
}

export async function main(params) {
  const value = params?.data?.value;
  const id = safeCustomerId(value?.id);
  const domain = emailDomain(value?.email);
  const created = timestamp(value?.created_at);
  const updated = timestamp(value?.updated_at);

  if (!value || typeof value !== 'object' || created === null || updated === null ||
      typeof value.email !== 'string' || domain === 'unknown' || id === 'unknown') {
    return { statusCode: 400, body: { error: 'invalid_customer_event' } };
  }
  if (created !== updated) {
    return { statusCode: 200, body: { status: 'skipped' } };
  }

  let phase = 'create_capture';
  try {
    const session = await post(CAPTURE_URL);
    const payload = await session.json();
    if (!payload || (typeof payload.capture_id !== 'string' && typeof payload.capture_id !== 'number') || !String(payload.capture_id)) {
      throw new Error('invalid_capture_id');
    }
    const updateUrl = captureUpdateUrl(payload.update_url);
    phase = 'send_welcome';
    await post(updateUrl, {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: value.email, created_at: value.created_at }),
    });
    return { statusCode: 200, body: { capture_id: payload.capture_id } };
  } catch (error) {
    // Never log the raw error, URLs or payload: they may contain customer data.
    console.error('customer_welcome_failed', {
      phase, customerId: id, emailDomain: domain,
      errorType: error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'timeout' : 'outbound_failure',
    });
    return { statusCode: 502, body: { error: 'welcome_notification_failed' } };
  }
}
