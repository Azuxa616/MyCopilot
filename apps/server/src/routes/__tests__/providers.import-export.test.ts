import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Hono } from 'hono';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  ImportProviderConfigResult,
  ProviderConfigExportPayload,
} from '@my-copilot/shared';
import { initDatabase, getDb } from '../../db/index.js';
import { errorMiddleware } from '../../middleware/error.js';
import { providersApp } from '../providers.js';
import { modelsApp } from '../models.js';
import { getProvider, listProviders } from '../../repo/provider.js';
import { listModelsByProvider } from '../../repo/model.js';

function createApp() {
  const app = new Hono();
  app.onError(errorMiddleware());
  app.route('/api/providers', providersApp);
  app.route('/api/providers/:providerId/models', modelsApp);
  return app;
}

describe('Provider config export / import routes & native protocol CRUD', () => {
  let testDir: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), 'my-copilot-import-export-'));
    initDatabase(testDir);
  });

  afterEach(() => {
    try {
      getDb().close();
    } catch {
      // ignore
    }
    rmSync(testDir, { recursive: true, force: true });
  });

  it('exports redacted config by default and includes plaintext secrets only when includeSecrets=true', async () => {
    const app = createApp();

    // Create native Anthropic & Gemini providers with secrets
    const antRes = await app.request('/api/providers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Anthropic Claude',
        type: 'anthropic',
        baseUrl: 'https://api.anthropic.com',
        apiKey: 'sk-ant-live-secret-9999',
        presetId: 'anthropic',
        extraHeaders: {
          'X-Workspace': 'research',
          'X-Auth-Token': 'top-secret-header-token',
        },
      }),
    });
    expect(antRes.status).toBe(201);
    const { data: ant } = (await antRes.json()) as { data: { id: string } };

    await app.request(`/api/providers/${ant.id}/models`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'claude-sonnet-4-20250514',
        displayName: 'Claude Sonnet 4',
        contextWindow: 200000,
        maxOutputTokens: 8192,
      }),
    });

    const gemRes = await app.request('/api/providers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Google Gemini',
        type: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKey: 'AIzaSySecretKey123456',
        presetId: 'gemini',
      }),
    });
    expect(gemRes.status).toBe(201);

    // 1. Default export: MUST be redacted (zero plaintext secrets)
    const defaultExportRes = await app.request('/api/providers/export');
    expect(defaultExportRes.status).toBe(200);
    const { data: redactedPayload } = (await defaultExportRes.json()) as {
      data: ProviderConfigExportPayload;
    };
    const redactedText = JSON.stringify(redactedPayload);
    expect(redactedPayload.version).toBe(1);
    expect(redactedPayload.includeSecrets).toBe(false);
    expect(redactedPayload.providers).toHaveLength(2);
    expect(redactedText).not.toContain('sk-ant-live-secret-9999');
    expect(redactedText).not.toContain('top-secret-header-token');
    expect(redactedText).not.toContain('AIzaSySecretKey123456');

    const exportedAnt = redactedPayload.providers.find((p) => p.type === 'anthropic')!;
    expect(exportedAnt.apiKey).toBe('****');
    expect(exportedAnt.extraHeaders?.['X-Workspace']).toBe('research');
    expect(exportedAnt.extraHeaders?.['X-Auth-Token']).toBe('****');
    expect(exportedAnt.models[0]?.name).toBe('claude-sonnet-4-20250514');
    expect(exportedAnt.models[0]?.contextWindow).toBe(200000);

    // 2. Explicit includeSecrets=true: contains plaintext secrets
    const secretExportRes = await app.request('/api/providers/export?includeSecrets=true');
    expect(secretExportRes.status).toBe(200);
    const { data: secretPayload } = (await secretExportRes.json()) as {
      data: ProviderConfigExportPayload;
    };
    expect(secretPayload.includeSecrets).toBe(true);
    const secretAnt = secretPayload.providers.find((p) => p.type === 'anthropic')!;
    expect(secretAnt.apiKey).toBe('sk-ant-live-secret-9999');
    expect(secretAnt.extraHeaders?.['X-Auth-Token']).toBe('top-secret-header-token');
  });

  it('imports with deduplication, never writes redacted placeholders as plaintext, and blocks SSRF URLs', async () => {
    const app = createApp();

    // Seed an existing provider with a real secret and one model
    const seedRes = await app.request('/api/providers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Anthropic Claude',
        type: 'anthropic',
        baseUrl: 'https://api.anthropic.com',
        apiKey: 'sk-ant-existing-real-key',
      }),
    });
    const { data: existingAnt } = (await seedRes.json()) as { data: { id: string } };
    await app.request(`/api/providers/${existingAnt.id}/models`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'claude-sonnet-4-20250514' }),
    });

    const payload: ProviderConfigExportPayload = {
      version: 1,
      exportedAt: Date.now(),
      includeSecrets: false,
      providers: [
        // 1. Duplicate provider (should be skipped without overwriting apiKey; new model should be added, dup model skipped)
        {
          name: 'Anthropic Claude',
          type: 'anthropic',
          baseUrl: 'https://api.anthropic.com/',
          apiKey: '****',
          enabled: true,
          apiPathMode: 'auto',
          models: [
            { name: 'claude-sonnet-4-20250514', enabled: true },
            { name: 'claude-3-5-haiku-20241022', enabled: true },
          ],
        },
        // 2. New Gemini provider with redacted apiKey & redacted sensitive header (placeholders must NOT be saved as plaintext!)
        {
          name: 'Google Gemini',
          type: 'gemini',
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
          apiKey: 'AIza****9999',
          enabled: true,
          apiPathMode: 'auto',
          extraHeaders: {
            'X-App': 'MyCopilot',
            'X-Api-Key': '****',
          },
          models: [
            { name: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', enabled: true },
            { name: 'gemini-2.5-flash', enabled: true }, // in-payload duplicate
          ],
        },
        // 3. SSRF-blocked provider (must be rejected with explicit error)
        {
          name: 'Evil IMDS',
          type: 'openai',
          baseUrl: 'http://169.254.169.254/latest/meta-data',
          apiKey: 'sk-evil',
          enabled: true,
          apiPathMode: 'auto',
          models: [{ name: 'gpt-4o', enabled: true }],
        },
      ],
    };

    const importRes = await app.request('/api/providers/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    expect(importRes.status).toBe(200);
    const { data: result } = (await importRes.json()) as { data: ImportProviderConfigResult };

    expect(result.importedProviders).toBe(1);
    expect(result.skippedProviders).toBe(1);
    expect(result.importedModels).toBe(2); // claude-3-5-haiku + gemini-2.5-flash
    expect(result.skippedModels).toBe(2); // claude-sonnet-4 + in-payload dup gemini-2.5-flash
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({
      providerIndex: 2,
      providerName: 'Evil IMDS',
      field: 'baseUrl',
    });

    // Existing Anthropic provider key was NOT overwritten
    expect(getProvider(existingAnt.id)?.apiKey).toBe('sk-ant-existing-real-key');
    expect(listModelsByProvider(existingAnt.id).map((m) => m.name).sort()).toEqual([
      'claude-3-5-haiku-20241022',
      'claude-sonnet-4-20250514',
    ]);

    // New Gemini provider did NOT store redacted apiKey or redacted sensitive header
    const providers = listProviders();
    const gemini = providers.find((p) => p.type === 'gemini')!;
    expect(gemini).toBeDefined();
    expect(gemini.apiKey).toBe('');
    expect(gemini.extraHeaders).toEqual({ 'X-App': 'MyCopilot' });
    expect(listModelsByProvider(gemini.id)).toHaveLength(1);

    // SSRF provider was NOT created
    expect(providers.find((p) => p.name === 'Evil IMDS')).toBeUndefined();
  });

  it('rejects malformed import payloads with 400', async () => {
    const app = createApp();

    const badVersion = await app.request('/api/providers/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: 99, providers: [] }),
    });
    expect(badVersion.status).toBe(400);

    const badShape = await app.request('/api/providers/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: 1, providers: 'not-an-array' }),
    });
    expect(badShape.status).toBe(400);
  });
});
