import type {
  ApiPathMode,
  CreateProviderParams,
  Provider,
  UpdateProviderParams,
} from '@my-copilot/shared';
import { getDb } from '../db/index.js';
import { generateId, now } from './base.js';

interface ProviderRow {
  id: string;
  name: string;
  type: string;
  base_url: string;
  api_key: string;
  enabled: number;
  preset_id: string | null;
  api_path_mode: string;
  extra_headers: string;
  created_at: number;
  updated_at: number;
}

function parseExtraHeaders(raw: string | null | undefined): Record<string, string> | undefined {
  if (!raw) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return undefined;
    }
    const entries = Object.entries(parsed as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    );
    if (entries.length === 0) return undefined;
    return Object.fromEntries(entries);
  } catch {
    return undefined;
  }
}

function normalizeApiPathMode(value: string | undefined): ApiPathMode {
  return value === 'exact' ? 'exact' : 'auto';
}

function rowToProvider(row: ProviderRow): Provider {
  const extraHeaders = parseExtraHeaders(row.extra_headers);
  return {
    id: row.id,
    name: row.name,
    type: row.type as Provider['type'],
    baseUrl: row.base_url,
    apiKey: row.api_key,
    enabled: Boolean(row.enabled),
    ...(row.preset_id ? { presetId: row.preset_id } : {}),
    apiPathMode: normalizeApiPathMode(row.api_path_mode),
    ...(extraHeaders ? { extraHeaders } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listProviders(): Provider[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM providers ORDER BY created_at DESC')
    .all() as ProviderRow[];
  return rows.map(rowToProvider);
}

export function getProvider(id: string): Provider | undefined {
  const db = getDb();
  const row = db.prepare('SELECT * FROM providers WHERE id = ?').get(id) as ProviderRow | undefined;
  return row ? rowToProvider(row) : undefined;
}

export function createProvider(params: CreateProviderParams): Provider {
  const db = getDb();
  const id = generateId();
  const ts = now();
  const enabled = params.enabled ?? true;
  const apiKey = params.apiKey ?? '';
  const presetId = params.presetId?.trim() || null;
  const apiPathMode = normalizeApiPathMode(params.apiPathMode);
  const extraHeaders =
    params.extraHeaders && Object.keys(params.extraHeaders).length > 0
      ? params.extraHeaders
      : undefined;
  const extraHeadersJson = extraHeaders ? JSON.stringify(extraHeaders) : '{}';

  db.prepare(
    `INSERT INTO providers (
       id, name, type, base_url, api_key, enabled,
       preset_id, api_path_mode, extra_headers,
       created_at, updated_at
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    params.name,
    params.type,
    params.baseUrl,
    apiKey,
    enabled ? 1 : 0,
    presetId,
    apiPathMode,
    extraHeadersJson,
    ts,
    ts,
  );

  return {
    id,
    name: params.name,
    type: params.type,
    baseUrl: params.baseUrl,
    apiKey,
    enabled,
    ...(presetId ? { presetId } : {}),
    apiPathMode,
    ...(extraHeaders ? { extraHeaders } : {}),
    createdAt: ts,
    updatedAt: ts,
  };
}

export function updateProvider(id: string, params: UpdateProviderParams): Provider | undefined {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM providers WHERE id = ?').get(id) as ProviderRow | undefined;
  if (!existing) return undefined;

  const name = params.name ?? existing.name;
  const type = params.type ?? existing.type;
  const baseUrl = params.baseUrl ?? existing.base_url;
  const apiKey = params.clearApiKey ? '' : (params.apiKey ?? existing.api_key);
  const enabled = params.enabled ?? Boolean(existing.enabled);
  const presetId =
    params.presetId !== undefined ? (params.presetId.trim() || null) : existing.preset_id;
  const apiPathMode =
    params.apiPathMode !== undefined
      ? normalizeApiPathMode(params.apiPathMode)
      : normalizeApiPathMode(existing.api_path_mode);

  const nextExtraHeaders =
    params.extraHeaders !== undefined
      ? (Object.keys(params.extraHeaders).length > 0 ? params.extraHeaders : undefined)
      : parseExtraHeaders(existing.extra_headers);
  const extraHeadersJson = nextExtraHeaders ? JSON.stringify(nextExtraHeaders) : '{}';
  const ts = now();

  db.prepare(
    `UPDATE providers
     SET name = ?, type = ?, base_url = ?, api_key = ?, enabled = ?,
         preset_id = ?, api_path_mode = ?, extra_headers = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    name,
    type,
    baseUrl,
    apiKey,
    enabled ? 1 : 0,
    presetId,
    apiPathMode,
    extraHeadersJson,
    ts,
    id,
  );

  return {
    id,
    name,
    type: type as Provider['type'],
    baseUrl,
    apiKey,
    enabled,
    ...(presetId ? { presetId } : {}),
    apiPathMode,
    ...(nextExtraHeaders ? { extraHeaders: nextExtraHeaders } : {}),
    createdAt: existing.created_at,
    updatedAt: ts,
  };
}

export function deleteProvider(id: string): boolean {
  const db = getDb();
  const result = db.prepare('DELETE FROM providers WHERE id = ?').run(id);
  return result.changes > 0;
}
