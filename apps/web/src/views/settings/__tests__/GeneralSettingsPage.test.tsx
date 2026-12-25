import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { ASK_USER_MAX_TIMEOUT_MS } from '@my-copilot/shared';
import { GeneralSettingsPage } from '../GeneralSettingsPage';
import { useConfigStore } from '../../../store/configStore';
import { showMessageAlert } from '../../../components/common/Alert/alertUtils';

vi.mock('../../../api', () => ({
  api: {
    fetchAskUserSettings: vi.fn(),
    saveAskUserSettings: vi.fn(),
  },
}));
vi.mock('../../../components/common/Alert/alertUtils', () => ({
  showMessageAlert: { success: vi.fn(), error: vi.fn() },
}));

import { api } from '../../../api';

const MAX_TIMEOUT_SECONDS = Math.floor(ASK_USER_MAX_TIMEOUT_MS / 1000);
const originalSubmitAuthToken = useConfigStore.getState().submitAuthToken;

describe('GeneralSettingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.fetchAskUserSettings).mockResolvedValue({ timeoutMs: 300_000 });
    vi.mocked(api.saveAskUserSettings).mockResolvedValue({ timeoutMs: 300_000 });
    useConfigStore.setState({
      authToken: 'secret-token-123',
      tokenError: null,
      submitAuthToken: originalSubmitAuthToken,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders flat divider rows without per-item card borders and supports Auth Token clear', async () => {
    const { container } = render(<GeneralSettingsPage />);

    expect(await screen.findByText('访问凭证 (Auth Token)')).toBeTruthy();
    expect(screen.getByText('已配置管理凭证')).toBeTruthy();
    expect(screen.getByText('问答卡片等待超时')).toBeTruthy();

    // 标题区底部细线分隔
    const header = container.querySelector('header');
    expect(header).not.toBeNull();
    expect(header?.className).toContain('border-b');
    expect(header?.className).toContain('border-border-base');
    expect(header?.className).toContain('pb-5');

    // 设置项容器采用扁平细线分隔行，逐项不套卡片边框
    const rowsContainer = screen.getByTestId('general-settings-rows');
    expect(rowsContainer.className).toContain('divide-y');
    expect(rowsContainer.className).toContain('divide-border-light');

    for (const testId of ['setting-row-auth-token', 'setting-row-ask-user-timeout']) {
      const row = screen.getByTestId(testId);
      expect(row.className).not.toContain('rounded-lg');
      expect(row.className).not.toContain('border-border-base');
      expect(row.className).not.toContain('bg-bg-primary');
    }

    // 清除凭证逻辑保持正常
    fireEvent.click(screen.getByRole('button', { name: '清除凭证' }));
    await waitFor(() => {
      expect(useConfigStore.getState().authToken).toBeNull();
      expect(screen.getByText('未配置凭证')).toBeTruthy();
    });
    expect(showMessageAlert.success).toHaveBeenCalledWith('访问凭证已清除');
  });

  it('toggles Auth Token visibility and saves trimmed token with feedback', async () => {
    const submitMock = vi.fn(async (token: string) => {
      useConfigStore.setState({ authToken: token, tokenError: null });
    });
    useConfigStore.setState({ authToken: null, tokenError: null, submitAuthToken: submitMock });

    render(<GeneralSettingsPage />);
    await screen.findByText('未配置凭证');

    const input = screen.getByLabelText('访问凭证 (Auth Token)') as HTMLInputElement;
    expect(input.type).toBe('password');

    fireEvent.click(screen.getByRole('button', { name: '显示凭证' }));
    expect(input.type).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: '隐藏凭证' }));
    expect(input.type).toBe('password');

    fireEvent.change(input, { target: { value: '  new-admin-token  ' } });
    fireEvent.click(screen.getByRole('button', { name: '保存凭证' }));

    await waitFor(() => {
      expect(submitMock).toHaveBeenCalledWith('new-admin-token');
      expect(showMessageAlert.success).toHaveBeenCalledWith('访问凭证已保存');
    });
    expect(screen.getByText('已配置管理凭证')).toBeTruthy();
  });

  it('surfaces token validation error when saving an invalid Auth Token', async () => {
    const submitMock = vi.fn(async () => {
      useConfigStore.setState({ tokenError: '令牌无效，请重试' });
    });
    useConfigStore.setState({ authToken: null, tokenError: null, submitAuthToken: submitMock });

    render(<GeneralSettingsPage />);
    await screen.findByText('未配置凭证');

    const input = screen.getByLabelText('访问凭证 (Auth Token)');
    fireEvent.change(input, { target: { value: 'bad-token' } });
    fireEvent.click(screen.getByRole('button', { name: '保存凭证' }));

    await waitFor(() => {
      expect(showMessageAlert.error).toHaveBeenCalledWith('令牌无效，请重试');
    });
  });

  it('collapses timeout controls when disabled, expands on toggle, validates and saves', async () => {
    vi.mocked(api.fetchAskUserSettings).mockResolvedValue({ timeoutMs: null });
    vi.mocked(api.saveAskUserSettings).mockResolvedValue({ timeoutMs: 120_000 });

    render(<GeneralSettingsPage />);

    const timeoutSwitch = await screen.findByRole('switch', { name: '开启问答卡片等待超时' });
    await waitFor(() => {
      expect(timeoutSwitch.getAttribute('aria-checked')).toBe('false');
    });
    expect(screen.queryByTestId('ask-user-timeout-controls')).toBeNull();

    // 开启开关后行内平滑展开（不套嵌套边框卡片）
    fireEvent.click(timeoutSwitch);
    const controls = screen.getByTestId('ask-user-timeout-controls');
    expect(controls.className).not.toContain('border-border-base');
    expect(controls.className).not.toContain('rounded-lg');

    const secondsInput = screen.getByLabelText('超时时间（秒）') as HTMLInputElement;
    const saveBtn = screen.getByRole('button', { name: '保存设置' }) as HTMLButtonElement;
    expect(secondsInput.value).toBe('300');
    expect(saveBtn.disabled).toBe(false);

    // 超出边界或非整数时阻止保存并提示校验错误
    fireEvent.change(secondsInput, { target: { value: String(MAX_TIMEOUT_SECONDS + 1) } });
    expect(saveBtn.disabled).toBe(true);
    expect(screen.getByText(`请输入 1 至 ${MAX_TIMEOUT_SECONDS} 之间的整数秒数。`)).toBeTruthy();

    fireEvent.change(secondsInput, { target: { value: '0' } });
    expect(saveBtn.disabled).toBe(true);

    // 合法整数可保存
    fireEvent.change(secondsInput, { target: { value: '120' } });
    expect(saveBtn.disabled).toBe(false);
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(api.saveAskUserSettings).toHaveBeenCalledWith(120_000);
      expect(showMessageAlert.success).toHaveBeenCalledWith('问答卡片超时设置已保存');
    });

    // 已保存开启态下关闭开关：持久化 null 并收起行内控件
    vi.mocked(api.saveAskUserSettings).mockResolvedValueOnce({ timeoutMs: null });
    fireEvent.click(timeoutSwitch);
    await waitFor(() => {
      expect(api.saveAskUserSettings).toHaveBeenCalledWith(null);
      expect(screen.queryByTestId('ask-user-timeout-controls')).toBeNull();
    });
  });

  it('reverts switch to enabled when persisting timeout disable fails', async () => {
    vi.mocked(api.fetchAskUserSettings).mockResolvedValue({ timeoutMs: 300_000 });
    vi.mocked(api.saveAskUserSettings).mockRejectedValueOnce(new Error('network error'));

    render(<GeneralSettingsPage />);

    const timeoutSwitch = await screen.findByRole('switch', { name: '开启问答卡片等待超时' });
    await waitFor(() => {
      expect(timeoutSwitch.getAttribute('aria-checked')).toBe('true');
    });

    fireEvent.click(timeoutSwitch);

    await waitFor(() => {
      expect(showMessageAlert.error).toHaveBeenCalledWith('保存问答卡片设置失败');
      expect(timeoutSwitch.getAttribute('aria-checked')).toBe('true');
      expect(screen.getByTestId('ask-user-timeout-controls')).toBeTruthy();
    });
  });
});
