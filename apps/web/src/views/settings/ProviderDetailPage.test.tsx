import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import type { Model, Provider } from '@my-copilot/shared';
import { ProviderDetailPage } from './ProviderDetailPage';

vi.mock('../../api', () => ({
  api: {
    fetchProviders: vi.fn(),
    fetchProvider: vi.fn(),
    createProvider: vi.fn(),
    updateProvider: vi.fn(),
    deleteProvider: vi.fn(),
    testDraftProvider: vi.fn(),
    fetchRemoteModels: vi.fn(),
    fetchRemoteModelsDraft: vi.fn(),
    exportProviderConfig: vi.fn(),
    importProviderConfig: vi.fn(),
    fetchModelsByProvider: vi.fn(),
    createModel: vi.fn(),
    batchCreateModels: vi.fn(),
    updateModel: vi.fn(),
    deleteModel: vi.fn(),
    testModelChat: vi.fn(),
    probeModelVision: vi.fn(),
    setModelVision: vi.fn(),
    fetchDefaultModel: vi.fn(),
    saveDefaultModel: vi.fn(),
  },
}));
vi.mock('../../components/common/Alert/alertUtils', () => ({
  showMessageAlert: { success: vi.fn(), error: vi.fn() },
}));

import { api } from '../../api';
import { showMessageAlert } from '../../components/common/Alert/alertUtils';

function makeProvider(over: Partial<Provider> = {}): Provider {
  return {
    id: 'p1',
    name: 'DeepSeek',
    type: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'sk-d****9f2a',
    enabled: true,
    apiPathMode: 'auto',
    createdAt: 1,
    updatedAt: 1,
    ...over,
  };
}

function makeModel(over: Partial<Model> = {}): Model {
  return {
    id: 'm1',
    providerId: 'p1',
    name: 'deepseek-flash',
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
    ...over,
  };
}

function renderPage(
  models: Model[],
  providersList: Provider[] = [makeProvider()],
  initialPath = '/settings/providers/p1',
) {
  vi.mocked(api.fetchProviders).mockResolvedValue(providersList);
  vi.mocked(api.fetchProvider).mockResolvedValue(providersList[0]!);
  vi.mocked(api.fetchModelsByProvider).mockImplementation(async (pid) =>
    models.filter((m) => m.providerId === pid),
  );
  vi.mocked(api.fetchDefaultModel).mockResolvedValue({ modelId: null });

  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/settings/providers" element={<ProviderDetailPage />} />
        <Route path="/settings/providers/:id" element={<ProviderDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

/** 打开某模型行的编辑弹窗。 */
async function openEditModal() {
  fireEvent.click(await screen.findByText('编辑'));
  await screen.findByText(/能力 · 图片输入/);
}

describe('ProviderDetailPage 模型行（正向能力 tag 形态）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    cleanup();
  });

  it('vision=yes → 模型行显示「视觉」tag（tooltip 含来源）', async () => {
    renderPage([
      makeModel({ capabilities: { vision: 'yes', sources: { vision: 'probe' }, probedAt: Date.now() } }),
    ]);
    const tag = await screen.findByText('视觉');
    expect(tag.getAttribute('title')).toContain('支持·探测');
  });

  it('vision=no / unknown → 行内不显示任何能力标记（只标"有什么"）', async () => {
    renderPage([
      makeModel({ capabilities: { vision: 'no', sources: { vision: 'probe' } } }),
      makeModel({ id: 'm2', name: 'other-model' }),
    ]);
    await screen.findByText('deepseek-flash');
    expect(screen.queryByText('视觉')).toBeNull();
    expect(screen.queryByText(/^图片 /)).toBeNull();
  });

  it('行内不再有探测按钮与能力下拉（收进编辑弹窗）', async () => {
    renderPage([makeModel()]);
    await screen.findByText('deepseek-flash');
    expect(screen.queryByText(/测试图片输入/)).toBeNull();
    expect(screen.queryByLabelText('deepseek-flash 图片输入能力')).toBeNull();
  });
});

describe('编辑弹窗内的能力区块', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    cleanup();
  });

  it('探测成功 → api 调用 + onModelUpdated 驱动行内「视觉」tag 出现', async () => {
    renderPage([makeModel()]);
    await openEditModal();

    const probed = makeModel({
      capabilities: { vision: 'yes', sources: { vision: 'probe' }, probedAt: Date.now() },
    });
    vi.mocked(api.probeModelVision).mockResolvedValue({
      model: probed,
      probe: { method: 'chat', vision: 'yes', source: 'probe' },
    });

    fireEvent.click(screen.getByText(/测试图片输入/));

    await waitFor(() => {
      expect(api.probeModelVision).toHaveBeenCalledWith('m1');
      expect(screen.getByText('视觉')).toBeTruthy();
    });
    expect(showMessageAlert.success).toHaveBeenCalledWith('探测成功：该模型支持图片输入');
  });

  it('探测 locked=true → 提示手动锁定', async () => {
    renderPage([
      makeModel({ capabilities: { vision: 'no', sources: { vision: 'manual' } } }),
    ]);
    await openEditModal();
    vi.mocked(api.probeModelVision).mockResolvedValue({
      model: makeModel({ capabilities: { vision: 'no', sources: { vision: 'manual' } } }),
      probe: { method: 'skipped', vision: 'no', source: 'manual', locked: true },
    });

    fireEvent.click(screen.getByText(/测试图片输入/));

    await waitFor(() => {
      expect(showMessageAlert.error).toHaveBeenCalledWith(expect.stringContaining('手动锁定'));
    });
  });

  it('弹窗内选「支持」→ api.setModelVision 写手动锁并刷新 tag', async () => {
    renderPage([makeModel()]);
    await openEditModal();
    vi.mocked(api.setModelVision).mockResolvedValue(
      makeModel({ capabilities: { vision: 'yes', sources: { vision: 'manual' } } }),
    );

    const select = screen.getByLabelText('deepseek-flash 图片输入能力');
    fireEvent.change(select, { target: { value: 'yes' } });

    await waitFor(() => {
      expect(api.setModelVision).toHaveBeenCalledWith('m1', 'yes');
      expect(screen.getByText('视觉')).toBeTruthy();
    });
  });

  it('弹窗内选「自动」→ 清除手动锁（null）', async () => {
    renderPage([
      makeModel({ capabilities: { vision: 'no', sources: { vision: 'manual' } } }),
    ]);
    await openEditModal();
    vi.mocked(api.setModelVision).mockResolvedValue(makeModel());

    const select = screen.getByLabelText('deepseek-flash 图片输入能力');
    fireEvent.change(select, { target: { value: 'unknown' } });

    await waitFor(() => {
      expect(api.setModelVision).toHaveBeenCalledWith('m1', null);
      expect(screen.queryByText('视觉')).toBeNull();
    });
  });
});

describe('ProviderWorkbench 新工作台核心交互与 5 项验收检查点', () => {
  const importPayload = {
    version: 1 as const,
    exportedAt: 1700000000000,
    includeSecrets: false,
    providers: [
      {
        name: 'Anthropic Claude',
        type: 'anthropic' as const,
        baseUrl: 'https://api.anthropic.com',
        apiKey: '****',
        enabled: true,
        apiPathMode: 'auto' as const,
        models: [{ name: 'claude-sonnet-4-20250514', enabled: true }],
      },
    ],
  };

  async function openImportModal() {
    renderPage([makeModel()]);
    await screen.findByText('deepseek-flash');
    fireEvent.click(screen.getByRole('button', { name: /导入\/导出/ }));
    expect(await screen.findByText('配置导入 / 导出')).toBeTruthy();
  }

  async function selectImportFile() {
    const file = new File([JSON.stringify(importPayload)], 'providers.json', {
      type: 'application/json',
    });
    fireEvent.change(screen.getByLabelText('选择配置文件'), { target: { files: [file] } });
    expect(await screen.findByTestId('import-file-preview')).toBeTruthy();
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    cleanup();
  });

  it('11 项预设弹窗预填智谱 GLM 并实时展示无重复 /v1 端点预览', async () => {
    renderPage([makeModel()]);
    await screen.findByText('deepseek-flash');

    fireEvent.click(screen.getByRole('button', { name: '添加' }));
    expect(await screen.findByText(/11 项主流云端与本地服务/)).toBeTruthy();

    fireEvent.click(screen.getByText('智谱 GLM (BigModel)'));
    await waitFor(() => {
      expect(screen.getByTestId('preview-chat-url').textContent).toBe(
        'https://open.bigmodel.cn/api/paas/v4/chat/completions',
      );
      expect(screen.getByTestId('preview-models-url').textContent).toBe(
        'https://open.bigmodel.cn/api/paas/v4/models',
      );
    });
    expect(screen.getByTestId('api-key-status-pill').textContent).toBe('未配置');
  });

  it('本地 Ollama 预设展示免鉴权提示且支持保存前草稿测通 (test-draft)', async () => {
    renderPage([makeModel()]);
    await screen.findByText('deepseek-flash');

    fireEvent.click(screen.getByRole('button', { name: '添加' }));
    fireEvent.click(await screen.findByText('Ollama (本地)'));

    await waitFor(() => {
      expect(screen.getByTestId('api-key-status-pill').textContent).toContain('本地/免鉴权服务可留空');
      expect(screen.getByTestId('preview-chat-url').textContent).toBe('http://localhost:11434/api/chat');
      expect(screen.getByTestId('preview-models-url').textContent).toBe('http://localhost:11434/api/tags');
    });

    vi.mocked(api.testDraftProvider).mockResolvedValue({
      success: true,
      latencyMs: 42,
      modelCount: 3,
    });
    fireEvent.click(screen.getByRole('button', { name: /测试连通/ }));

    await waitFor(() => {
      expect(api.testDraftProvider).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'ollama', baseUrl: 'http://localhost:11434' }),
      );
      expect(screen.getByTestId('connection-test-result').textContent).toContain('42 ms');
    });
  });

  it('已有密钥支持清空 Key 并在保存时提交 clearApiKey: true', async () => {
    const provider = makeProvider({ apiKey: 'sk-d****9f2a' });
    renderPage([makeModel()], [provider]);
    await screen.findByText('deepseek-flash');

    expect(screen.getByTestId('api-key-status-pill').textContent).toContain('已配置 (sk-d****9f2a)');
    fireEvent.click(screen.getByRole('button', { name: '清空 Key' }));
    expect(screen.getByTestId('api-key-status-pill').textContent).toContain('待清空');

    vi.mocked(api.updateProvider).mockResolvedValue(makeProvider({ apiKey: '' }));
    fireEvent.click(screen.getByRole('button', { name: '保存配置' }));

    await waitFor(() => {
      expect(api.updateProvider).toHaveBeenCalledWith(
        'p1',
        expect.objectContaining({ clearApiKey: true }),
      );
    });
  });

  it('从服务商拉取模型去重禁用已存在项、展示建议视觉标签，并支持行内对话冒烟测试', async () => {
    renderPage([makeModel({ name: 'gpt-4o' })]);
    await screen.findByText('gpt-4o');

    vi.mocked(api.fetchRemoteModels).mockResolvedValue([
      { id: 'gpt-4o', name: 'gpt-4o', suggestedVision: 'yes', alreadyAdded: true },
      { id: 'gpt-4o-mini', name: 'gpt-4o-mini', suggestedVision: 'yes', alreadyAdded: false },
    ]);

    fireEvent.click(screen.getByRole('button', { name: /从服务商拉取模型/ }));
    expect(await screen.findByText('已在列表中')).toBeTruthy();
    expect(screen.getAllByText('建议：视觉').length).toBe(2);

    // Close modal & run inline test-chat
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    vi.mocked(api.testModelChat).mockResolvedValue({
      success: true,
      latencyMs: 185,
      replyPreview: 'OK!',
    });

    fireEvent.click(screen.getByRole('button', { name: /对话测试/ }));
    await waitFor(() => {
      expect(screen.getByTestId('test-chat-result-m1').textContent).toContain('185 ms');
      expect(screen.getByTestId('test-chat-result-m1').textContent).toContain('OK!');
    });
  });

  it('停用服务商显示级联提示条；删除走受控确认弹窗（零 window.confirm）', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    renderPage([makeModel()], [makeProvider({ enabled: false })]);

    expect(await screen.findByTestId('disabled-provider-banner')).toBeTruthy();

    vi.mocked(api.deleteModel).mockResolvedValue(undefined);
    const deleteButtons = screen.getAllByRole('button', { name: '删除' });
    // Model row delete button is the second "删除" button (first is provider header delete)
    fireEvent.click(deleteButtons[1]!);

    expect(await screen.findByText('删除模型')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

    await waitFor(() => {
      expect(api.deleteModel).toHaveBeenCalledWith('m1');
    });
    expect(confirmSpy).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it('在左栏切换任意服务商启停 Switch 时保留当前右栏未保存改动（不清空脏表单）', async () => {
    const p1 = makeProvider({ id: 'p1', name: 'DeepSeek', enabled: true });
    const p2 = makeProvider({ id: 'p2', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', enabled: true });
    renderPage([makeModel()], [p1, p2], '/settings/providers/p1');

    const nameInput = (await screen.findByDisplayValue('DeepSeek')) as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'DeepSeek Edited Unsaved' } });
    expect(nameInput.value).toBe('DeepSeek Edited Unsaved');

    vi.mocked(api.updateProvider).mockResolvedValue({ ...p2, enabled: false });
    const toggleP2 = screen.getByRole('switch', { name: '启用或停用 OpenAI' });
    fireEvent.click(toggleP2);

    await waitFor(() => {
      expect(api.updateProvider).toHaveBeenCalledWith('p2', { enabled: false });
    });
    expect((screen.getByDisplayValue('DeepSeek Edited Unsaved') as HTMLInputElement).value).toBe(
      'DeepSeek Edited Unsaved',
    );
  });

  it('快速切换服务商时忽略过期异步连通探测响应（防止串台）', async () => {
    const p1 = makeProvider({ id: 'p1', name: 'DeepSeek', enabled: true });
    const p2 = makeProvider({ id: 'p2', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', enabled: true });
    renderPage([makeModel()], [p1, p2], '/settings/providers/p1');
    await screen.findByDisplayValue('DeepSeek');

    let resolveSlowTest!: (v: { success: boolean; latencyMs: number }) => void;
    vi.mocked(api.testDraftProvider).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSlowTest = resolve;
        }),
    );

    fireEvent.click(screen.getByRole('button', { name: /测试连通/ }));
    // Immediately switch to OpenAI before DeepSeek's slow test resolves
    fireEvent.click(screen.getByText('OpenAI'));
    await screen.findByDisplayValue('OpenAI');

    // Now resolve the stale test from DeepSeek
    resolveSlowTest({ success: true, latencyMs: 999 });
    await new Promise((r) => setTimeout(r, 20));

    expect(screen.queryByTestId('connection-test-result')).toBeNull();
  });

  it('Wave 2: 支持选择 Anthropic 与 Google Gemini 原生预设并展示实时端点预览与协议说明', async () => {
    renderPage([makeModel()]);
    await screen.findByText('deepseek-flash');

    // Select Anthropic Claude native preset
    fireEvent.click(screen.getByRole('button', { name: '添加' }));
    fireEvent.click(await screen.findByText('Anthropic Claude'));

    await waitFor(() => {
      expect((screen.getByLabelText('协议类型') as HTMLSelectElement).value).toBe('anthropic');
      expect(screen.getByTestId('preview-chat-url').textContent).toBe(
        'https://api.anthropic.com/v1/messages',
      );
      expect(screen.getByTestId('preview-models-url').textContent).toBe(
        'https://api.anthropic.com/v1/models',
      );
      expect(screen.getByTestId('protocol-helper-text').textContent).toContain('x-api-key');
    });

    // Switch to Google Gemini native preset
    fireEvent.click(screen.getByRole('button', { name: '添加' }));
    fireEvent.click(await screen.findByText('Google Gemini'));

    await waitFor(() => {
      expect((screen.getByLabelText('协议类型') as HTMLSelectElement).value).toBe('gemini');
      expect(screen.getByTestId('preview-chat-url').textContent).toBe(
        'https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse',
      );
      expect(screen.getByTestId('preview-models-url').textContent).toBe(
        'https://generativelanguage.googleapis.com/v1beta/models',
      );
      expect(screen.getByTestId('protocol-helper-text').textContent).toContain('x-goog-api-key');
    });
  });

  it('Wave 2: 配置导入/导出弹窗默认脱敏导出、勾选明文弹出风险提示、导入展示去重与校验反馈', async () => {
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    const createObjectUrlMock = vi.fn().mockReturnValue('blob:mock');
    const revokeObjectUrlMock = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlMock,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrlMock,
    });
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    try {
      renderPage([makeModel()]);
      await screen.findByText('deepseek-flash');

      fireEvent.click(screen.getByRole('button', { name: /导入\/导出/ }));
      expect(await screen.findByText('配置导入 / 导出')).toBeTruthy();

      // 1. Default export: includeSecrets unchecked → calls exportProviderConfig(false)
      const secretsCheckbox = screen.getByLabelText('包含明文 API Key 与敏感请求头') as HTMLInputElement;
      expect(secretsCheckbox.checked).toBe(false);
      expect(screen.queryByTestId('export-secrets-warning')).toBeNull();

      vi.mocked(api.exportProviderConfig).mockResolvedValueOnce({
        version: 1,
        exportedAt: 1700000000000,
        includeSecrets: false,
        providers: [],
      });
      fireEvent.click(screen.getByRole('button', { name: /导出 JSON 文件/ }));

      await waitFor(() => {
        expect(api.exportProviderConfig).toHaveBeenCalledWith(false);
        expect(createObjectUrlMock).toHaveBeenCalled();
      });

      // 2. Check includeSecrets → warning banner appears & calls exportProviderConfig(true)
      fireEvent.click(secretsCheckbox);
      expect(screen.getByTestId('export-secrets-warning')).toBeTruthy();

      vi.mocked(api.exportProviderConfig).mockResolvedValueOnce({
        version: 1,
        exportedAt: 1700000000000,
        includeSecrets: true,
        providers: [],
      });
      fireEvent.click(screen.getByRole('button', { name: /导出 JSON 文件/ }));

      await waitFor(() => {
        expect(api.exportProviderConfig).toHaveBeenCalledWith(true);
      });

      // 3. Upload JSON file & confirm import → displays dedup & error summary
      const file = new File([JSON.stringify(importPayload)], 'providers.json', {
        type: 'application/json',
      });
      const fileInput = screen.getByLabelText('选择配置文件');
      fireEvent.change(fileInput, { target: { files: [file] } });

      expect(await screen.findByTestId('import-file-preview')).toBeTruthy();
      expect(screen.getByTestId('import-file-preview').textContent).toContain('1 个服务商 / 1 个模型');

      vi.mocked(api.importProviderConfig).mockResolvedValueOnce({
        importedProviders: 1,
        skippedProviders: 1,
        importedModels: 1,
        skippedModels: 2,
        errors: [
          {
            providerIndex: 1,
            providerName: 'Blocked',
            field: 'baseUrl',
            message: 'Blocked URL',
          },
        ],
      });

      fireEvent.click(screen.getByRole('button', { name: /确认导入/ }));

      await waitFor(() => {
        expect(api.importProviderConfig).toHaveBeenCalledWith(importPayload);
        const summary = screen.getByTestId('import-result-summary');
        expect(summary.textContent).toContain('新增服务商：1');
        expect(summary.textContent).toContain('跳过重复服务商：1');
        expect(summary.textContent).toContain('Blocked (baseUrl)：Blocked URL');
      });
      expect(screen.getByText('配置导入 / 导出')).toBeTruthy();
      expect(screen.getByTestId('import-parse-error').textContent).toContain('新增 1 个服务商、1 个模型');
      expect(screen.getByTestId('import-parse-error').textContent).toContain('1 项被拒绝或校验失败');
      expect(showMessageAlert.error).not.toHaveBeenCalled();
      expect(api.fetchProviders).toHaveBeenCalledTimes(2);

      // 4. Oversized (> 1 MiB) file rejected client-side before calling API
      const hugeFile = new File(['x'.repeat(1024 * 1024 + 10)], 'huge.json', {
        type: 'application/json',
      });
      fireEvent.change(fileInput, { target: { files: [hugeFile] } });
      expect(await screen.findByTestId('import-parse-error')).toBeTruthy();
      expect(screen.getByTestId('import-parse-error').textContent).toContain('1 MiB');
      expect(api.importProviderConfig).toHaveBeenCalledTimes(1);
    } finally {
      await vi.waitFor(() => expect(revokeObjectUrlMock).toHaveBeenCalledTimes(2), {
        timeout: 2000,
      });
      Object.defineProperty(URL, 'createObjectURL', {
        configurable: true,
        writable: true,
        value: origCreateObjectURL,
      });
      Object.defineProperty(URL, 'revokeObjectURL', {
        configurable: true,
        writable: true,
        value: origRevokeObjectURL,
      });
      anchorClickSpy.mockRestore();
    }
  });

  it('导入完全成功时通过 toast 展示新增与跳过数量，并自动关闭弹窗', async () => {
    await openImportModal();
    await selectImportFile();
    vi.mocked(api.importProviderConfig).mockResolvedValueOnce({
      importedProviders: 0,
      skippedProviders: 1,
      importedModels: 0,
      skippedModels: 2,
      errors: [],
    });

    fireEvent.click(screen.getByRole('button', { name: /确认导入/ }));

    await waitFor(() => {
      expect(showMessageAlert.success).toHaveBeenCalledWith(
        '导入完成：新增 0 个服务商、0 个模型，跳过 3 个重复项',
      );
      expect(screen.queryByText('配置导入 / 导出')).toBeNull();
    });
    expect(api.importProviderConfig).toHaveBeenCalledWith(importPayload);
  });

  it('JSON 解析失败时保留弹窗并在表单下方就地报错', async () => {
    await openImportModal();
    const invalidFile = new File(['{ invalid json'], 'invalid.json', {
      type: 'application/json',
    });

    fireEvent.change(screen.getByLabelText('选择配置文件'), {
      target: { files: [invalidFile] },
    });

    expect(await screen.findByTestId('import-parse-error')).toBeTruthy();
    expect(screen.getByTestId('import-parse-error').textContent).toContain('无法解析所选 JSON 文件');
    expect(screen.getByText('配置导入 / 导出')).toBeTruthy();
    expect(api.importProviderConfig).not.toHaveBeenCalled();
  });

  it('导入接口失败时保留弹窗并就地展示错误，不弹全局错误提示', async () => {
    await openImportModal();
    await selectImportFile();
    vi.mocked(api.importProviderConfig).mockRejectedValueOnce(new Error('网络连接失败'));

    fireEvent.click(screen.getByRole('button', { name: /确认导入/ }));

    await waitFor(() => {
      expect(screen.getByTestId('import-parse-error').textContent).toContain('网络连接失败');
    });
    expect(screen.getByText('配置导入 / 导出')).toBeTruthy();
    expect(showMessageAlert.error).not.toHaveBeenCalled();
  });
});
