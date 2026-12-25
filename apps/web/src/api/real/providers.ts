// 提供商与模型域 API：provider/model CRUD、草稿测通、远端拉取、批量导入、对话冒烟与视觉能力管理

import type {
    BatchCreateModelsResult,
    CreateModelParams,
    CreateProviderParams,
    FetchedModelItem,
    FetchModelsDraftParams,
    ImportProviderConfigResult,
    Model,
    ModelTestChatResult,
    ProbeVisionResponse,
    Provider,
    ProviderConfigExportPayload,
    ProviderTestResult,
    TestDraftProviderParams,
    UpdateModelParams,
    UpdateProviderParams,
} from '@my-copilot/shared';
import { enhancedFetch } from '../request';

// ─── Provider APIs ───

export async function fetchProviders(): Promise<Provider[]> {
    const response = await enhancedFetch<{ data: Provider[] }>('/api/providers', {
        method: 'GET',
        timeout: 30000,
        retry: true,
        maxRetries: 3,
    });
    return response.data;
}

export async function createProvider(params: CreateProviderParams): Promise<Provider> {
    const response = await enhancedFetch<{ data: Provider }>('/api/providers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        timeout: 30000,
    });
    return response.data;
}

export async function updateProvider(id: string, params: UpdateProviderParams): Promise<Provider> {
    const response = await enhancedFetch<{ data: Provider }>(`/api/providers/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        timeout: 30000,
    });
    return response.data;
}

export async function deleteProvider(id: string): Promise<void> {
    await enhancedFetch<{ data: { deleted: boolean } }>(`/api/providers/${id}`, {
        method: 'DELETE',
        timeout: 30000,
    });
}

export async function testProvider(id: string): Promise<ProviderTestResult> {
    const response = await enhancedFetch<{ data: ProviderTestResult }>(`/api/providers/${id}/test`, {
        method: 'POST',
        timeout: 30000,
    });
    return response.data;
}

export async function testDraftProvider(params: TestDraftProviderParams): Promise<ProviderTestResult> {
    const response = await enhancedFetch<{ data: ProviderTestResult }>('/api/providers/test-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        timeout: 30000,
    });
    return response.data;
}

export async function fetchRemoteModels(providerId: string): Promise<FetchedModelItem[]> {
    const response = await enhancedFetch<{ data: FetchedModelItem[] }>(`/api/providers/${providerId}/fetch-models`, {
        method: 'POST',
        timeout: 30000,
    });
    return response.data;
}

export async function fetchRemoteModelsDraft(params: FetchModelsDraftParams): Promise<FetchedModelItem[]> {
    const response = await enhancedFetch<{ data: FetchedModelItem[] }>('/api/providers/fetch-models-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        timeout: 30000,
    });
    return response.data;
}

export async function exportProviderConfig(includeSecrets = false): Promise<ProviderConfigExportPayload> {
    const query = includeSecrets ? '?includeSecrets=true' : '';
    const response = await enhancedFetch<{ data: ProviderConfigExportPayload }>(`/api/providers/export${query}`, {
        method: 'GET',
        timeout: 30000,
    });
    return response.data;
}

export async function importProviderConfig(
    payload: ProviderConfigExportPayload,
): Promise<ImportProviderConfigResult> {
    const response = await enhancedFetch<{ data: ImportProviderConfigResult }>('/api/providers/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        timeout: 30000,
    });
    return response.data;
}

// ─── Model APIs ───

export async function fetchProvider(id: string): Promise<Provider> {
    const response = await enhancedFetch<{ data: Provider }>(`/api/providers/${id}`, {
        method: 'GET',
        timeout: 30000,
        retry: true,
        maxRetries: 3,
    });
    return response.data;
}

export async function fetchModelsByProvider(providerId: string): Promise<Model[]> {
    const response = await enhancedFetch<{ data: Model[] }>(`/api/providers/${providerId}/models`, {
        method: 'GET',
        timeout: 30000,
        retry: true,
        maxRetries: 3,
    });
    return response.data;
}

export async function fetchAllModels(): Promise<Model[]> {
    const response = await enhancedFetch<{ data: Model[] }>('/api/models', {
        method: 'GET',
        timeout: 30000,
        retry: true,
        maxRetries: 3,
    });
    return response.data;
}

export async function createModel(
    providerId: string,
    params: Omit<CreateModelParams, 'providerId'> | CreateModelParams,
): Promise<Model> {
    const response = await enhancedFetch<{ data: Model }>(`/api/providers/${providerId}/models`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        timeout: 30000,
    });
    return response.data;
}

export async function batchCreateModels(
    providerId: string,
    models: Array<Omit<CreateModelParams, 'providerId'>>,
): Promise<BatchCreateModelsResult> {
    const response = await enhancedFetch<{ data: BatchCreateModelsResult }>(`/api/providers/${providerId}/models/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ models }),
        timeout: 30000,
    });
    return response.data;
}

export async function updateModel(id: string, params: UpdateModelParams): Promise<Model> {
    const response = await enhancedFetch<{ data: Model }>(`/api/models/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        timeout: 30000,
    });
    return response.data;
}

export async function deleteModel(id: string): Promise<void> {
    await enhancedFetch<{ data: { deleted: boolean } }>(`/api/models/${id}`, {
        method: 'DELETE',
        timeout: 30000,
    });
}

export async function testModelChat(id: string): Promise<ModelTestChatResult> {
    const response = await enhancedFetch<{ data: ModelTestChatResult }>(`/api/models/${id}/test-chat`, {
        method: 'POST',
        timeout: 30000,
    });
    return response.data;
}

/**
 * Probe model vision capability with a tiny real image request
 * POST /api/models/:id/probe-vision
 *
 * 服务端探测超时 30s，客户端放宽到 45s 容纳排队与代理。
 */
export async function probeModelVision(id: string): Promise<ProbeVisionResponse> {
    const response = await enhancedFetch<{ data: ProbeVisionResponse }>(`/api/models/${id}/probe-vision`, {
        method: 'POST',
        timeout: 45000,
    });
    return response.data;
}

/**
 * Manually set / clear model vision capability (writes the source=manual lock)
 * PATCH /api/models/:id/capabilities — vision: 'yes' | 'no' | null（null = 清除，回到 unknown）
 */
export async function setModelVision(id: string, vision: 'yes' | 'no' | null): Promise<Model> {
    const response = await enhancedFetch<{ data: Model }>(`/api/models/${id}/capabilities`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vision }),
        timeout: 30000,
    });
    return response.data;
}
