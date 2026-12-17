import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { GeneralSettingsPage } from '../GeneralSettingsPage';
import { useConfigStore } from '../../../store/configStore';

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

describe('GeneralSettingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.fetchAskUserSettings).mockResolvedValue({ timeoutMs: 300_000 });
    useConfigStore.setState({ authToken: 'secret-token-123', tokenError: null });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders migrated Auth Token card and Ask-User Timeout card together', async () => {
    render(<GeneralSettingsPage />);

    expect(await screen.findByText('访问凭证 (Auth Token)')).toBeTruthy();
    expect(screen.getByText('已配置管理凭证')).toBeTruthy();
    expect(screen.getByText('问答卡片等待超时')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '清除凭证' }));
    await waitFor(() => {
      expect(useConfigStore.getState().authToken).toBeNull();
      expect(screen.getByText('未配置凭证')).toBeTruthy();
    });
  });
});
