// 设置域 API：ask_user 等待超时与全局默认模型设置

import type { DefaultModelSetting } from '@my-copilot/shared';
import { enhancedFetch } from '../request';

/**
 * Fetch the ask_user wait timeout setting（null = 不超时）。
 * GET /api/settings/ask-user
 */
export async function fetchAskUserSettings(): Promise<{ timeoutMs: number | null }> {
    const response = await enhancedFetch<{ data: { timeoutMs: number | null } }>(
        '/api/settings/ask-user',
        {
            method: 'GET',
            timeout: 30000,
        }
    );
    return response.data;
}

/**
 * Save the ask_user wait timeout setting（null/0 = 关闭超时）。
 * PUT /api/settings/ask-user
 */
export async function saveAskUserSettings(timeoutMs: number | null): Promise<{ timeoutMs: number | null }> {
    const response = await enhancedFetch<{ data: { timeoutMs: number | null } }>(
        '/api/settings/ask-user',
        {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ timeoutMs }),
            timeout: 30000,
        }
    );
    return response.data;
}

/**
 * Fetch global default model id（若未设置或所属模型/服务商已禁用/删除返回 null）。
 * GET /api/settings/default-model
 */
export async function fetchDefaultModel(): Promise<DefaultModelSetting> {
    const response = await enhancedFetch<{ data: DefaultModelSetting }>(
        '/api/settings/default-model',
        {
            method: 'GET',
            timeout: 30000,
        }
    );
    return response.data;
}

/**
 * Save global default model id（传 null 清除）。
 * PUT /api/settings/default-model
 */
export async function saveDefaultModel(modelId: string | null): Promise<DefaultModelSetting> {
    const response = await enhancedFetch<{ data: DefaultModelSetting }>(
        '/api/settings/default-model',
        {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ modelId }),
            timeout: 30000,
        }
    );
    return response.data;
}
