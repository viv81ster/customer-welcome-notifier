import { afterEach, describe, expect, it, vi } from 'vitest';
import { main } from './index.js';

const captureUrl = 'https://aisenseapi.com/services/v1/webhook_capture';
const updateUrl = `${captureUrl}/capture-123`;
const customer = (overrides = {}) => ({
  data: { value: {
    id: '42', email: 'someone@example.com',
    created_at: '2026-12-28 12:00:00', updated_at: '2026-12-28T12:00:00Z',
    ...overrides,
  } },
});

function response(body, ok = true, status = 200) {
  return { ok, status, json: vi.fn().mockResolvedValue(body) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('handle-customer-welcome', () => {
  it('posts an empty create request and forwards the event creation timestamp', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ capture_id: 'capture-123', update_url: updateUrl }))
      .mockResolvedValueOnce(response({}));
    vi.stubGlobal('fetch', fetchMock);

    expect(await main(customer())).toEqual({ statusCode: 200, body: { capture_id: 'capture-123' } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe(captureUrl);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST' });
    expect(fetchMock.mock.calls[0][1]).not.toHaveProperty('body');
    expect(fetchMock.mock.calls[1][0]).toBe(updateUrl);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json' } });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ email: 'someone@example.com', created_at: '2026-12-28 12:00:00' });
  });

  it('skips saved customer updates without sending HTTP requests', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await main(customer({ updated_at: '2026-12-29 12:00:00' }))).toEqual({ statusCode: 200, body: { status: 'skipped' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects malformed events without sending HTTP requests', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await main(customer({ created_at: 'not a date' }))).toEqual({ statusCode: 400, body: { error: 'invalid_customer_event' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('catches create failures and never calls the update URL or retries', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response(null, false, 503));
    const logger = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', fetchMock);
    expect(await main(customer())).toEqual({ statusCode: 502, body: { error: 'welcome_notification_failed' } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(logger).toHaveBeenCalledOnce();
    expect(logger.mock.calls[0][1]).toMatchObject({ phase: 'create_capture', customerId: '42', emailDomain: 'example.com' });
    expect(JSON.stringify(logger.mock.calls)).not.toContain('someone@');
  });

  it('catches update failures without retrying and does not leak the email in logs', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ capture_id: 'capture-123', update_url: updateUrl }))
      .mockRejectedValueOnce(new Error('network failure'));
    const logger = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', fetchMock);
    expect(await main(customer())).toEqual({ statusCode: 502, body: { error: 'welcome_notification_failed' } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(logger.mock.calls[0][1]).toMatchObject({ phase: 'send_welcome', emailDomain: 'example.com' });
    expect(JSON.stringify(logger.mock.calls)).not.toContain('someone@');
  });

  it('does not follow a capture service response that points outside the capture service', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response({ capture_id: 'capture-123', update_url: 'http://127.0.0.1/internal' }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', fetchMock);
    expect(await main(customer())).toEqual({ statusCode: 502, body: { error: 'welcome_notification_failed' } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
