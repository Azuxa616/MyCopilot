import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Hono } from 'hono';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initDatabase, getDb } from '../../db/index.js';
import { errorMiddleware } from '../../middleware/error.js';
import { providersApp } from '../providers.js';
import { modelsApp, modelCapabilitiesApp } from '../models.js';
import { defaultModelSettingsApp } from '../settings.js';
import { getProvider } from '../../repo/provider.js';
import { listAllEnabledModels } from '../../repo/model.js';

function createApp() {
  const app = new Hono();
  app.onError(errorMiddleware());
  app.route('/api/providers', providersApp);
  app.route('/api/providers/:providerId/models', modelsApp);
  app.route('/api/models', modelCapabilitiesApp);
  app.route('/api/settings/default-model', defaultModelSettingsApp);
  return app;
}

describe('Provider workbench integration routes', () => {
  let testDir: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), 'my-copilot-workbench-'));
    initDatabase(testDir);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    try {
      getDb().close();
    } catch {
      // ignore
    }
    rmSync(testDir, { recursive: true, force: true });
  });

  it('supports empty apiKey for local openai, clearApiKey on PATCH, and extraHeaders validation + masking', async () => {
    const app = createApp();

    // Create OpenAI-compatible local provider without API key + with sensitive & normal headers
    const createRes = await app.request('/api/providers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'LM Studio',
        type: 'openai',
        baseUrl: 'http://localhost:1234/v1',
        presetId: 'lmstudio',
        apiPathMode: 'auto',
        extraHeaders: {
          'X-Title': 'MyCopilot',
          'X-Api-Key': 'secret-header-token-9999',
        },
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      data: { id: string; apiKey: string; extraHeaders?: Record<string, string> };
    };
    expect(created.data.apiKey).toBe(''); // maskApiKey('') === ''
    expect(created.data.extraHeaders?.['X-Title']).toBe('MyCopilot');
    expect(created.data.extraHeaders?.['X-Api-Key']).toBe('secr****9999');

    // Reject hop-by-hop header
    const badHeaderRes = await app.request(`/api/providers/${created.data.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extraHeaders: { Host: 'evil.com' } }),
    });
    expect(badHeaderRes.status).toBe(400);

    // Round-trip masked sensitive header keeps stored value, and set + clear apiKey works
    const setKeyRes = await app.request(`/api/providers/${created.data.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiKey: 'sk-1234567890abcdef',
        extraHeaders: {
          'X-Title': 'UpdatedTitle',
          'X-Api-Key': 'secr****9999',
        },
      }),
    });
    expect(setKeyRes.status).toBe(200);
    expect(getProvider(created.data.id)?.apiKey).toBe('sk-1234567890abcdef');
    expect(getProvider(created.data.id)?.extraHeaders?.['X-Api-Key']).toBe('secret-header-token-9999');
    expect(getProvider(created.data.id)?.extraHeaders?.['X-Title']).toBe('UpdatedTitle');

    // Explicit clearApiKey resets to ''
    const clearRes = await app.request(`/api/providers/${created.data.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clearApiKey: true }),
    });
    expect(clearRes.status).toBe(200);
    const cleared = (await clearRes.json()) as { data: { apiKey: string } };
    expect(cleared.data.apiKey).toBe('');
    expect(getProvider(created.data.id)?.apiKey).toBe('');
  });

  it('POST /test-draft reuses stored credentials when providerId is passed', async () => {
    const app = createApp();
    const createRes = await app.request('/api/providers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'OpenAI',
        type: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-live-secret-123456',
      }),
    });
    const { data: provider } = (await createRes.json()) as { data: { id: string } };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ data: [{ id: 'gpt-4o' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const draftRes = await app.request('/api/providers/test-draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        providerId: provider.id,
      }),
    });
    expect(draftRes.status).toBe(200);
    const body = (await draftRes.json()) as { data: { success: boolean; modelCount?: number } };
    expect(body.data.success).toBe(true);
    expect(body.data.modelCount).toBe(1);
    expect((fetchSpy.mock.calls[0]![1]?.headers as Record<string, string>)['Authorization']).toBe(
      'Bearer sk-live-secret-123456',
    );
  });

  it('handles single create 409 conflict, catalog vision init, batch idempotent import, and default-model cascade', async () => {
    const app = createApp();
    const pRes = await app.request('/api/providers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'OpenAI',
        type: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-1234567890',
      }),
    });
    const { data: provider } = (await pRes.json()) as { data: { id: string } };

    // Single create gpt-4o → auto catalog vision capability
    const m1Res = await app.request(`/api/providers/${provider.id}/models`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'gpt-4o', contextWindow: 128000, maxOutputTokens: 16384 }),
    });
    expect(m1Res.status).toBe(201);
    const { data: m1 } = (await m1Res.json()) as {
      data: { id: string; contextWindow: number; capabilities?: { vision?: string; sources?: { vision?: string } } };
    };
    expect(m1.contextWindow).toBe(128000);
    expect(m1.capabilities).toEqual({ vision: 'yes', sources: { vision: 'catalog' } });

    // Duplicate single create → 409 Conflict
    const dupRes = await app.request(`/api/providers/${provider.id}/models`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'gpt-4o' }),
    });
    expect(dupRes.status).toBe(409);

    // Batch create idempotently skips gpt-4o and creates new ones (with catalog vision on glm-4v-plus)
    const batchRes = await app.request(`/api/providers/${provider.id}/models/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        models: [{ name: 'gpt-4o' }, { name: 'glm-4v-plus' }, { name: 'o3-mini' }],
      }),
    });
    expect(batchRes.status).toBe(201);
    const { data: batch } = (await batchRes.json()) as {
      data: { created: Array<{ name: string; capabilities?: { vision?: string } }>; skipped: string[] };
    };
    expect(batch.skipped).toEqual(['gpt-4o']);
    expect(batch.created.map((m) => m.name)).toEqual(['glm-4v-plus', 'o3-mini']);
    expect(batch.created[0]!.capabilities?.vision).toBe('yes');

    // Set default model
    const putDef = await app.request('/api/settings/default-model', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modelId: m1.id }),
    });
    expect(putDef.status).toBe(200);
    expect(((await putDef.json()) as { data: { modelId: string | null } }).data.modelId).toBe(m1.id);

    // Disable provider → listAllEnabledModels returns empty & GET default-model returns null
    await app.request(`/api/providers/${provider.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });
    expect(listAllEnabledModels()).toHaveLength(0);

    const getDef = await app.request('/api/settings/default-model');
    expect(getDef.status).toBe(200);
    expect(((await getDef.json()) as { data: { modelId: string | null } }).data.modelId).toBeNull();
  });
});
