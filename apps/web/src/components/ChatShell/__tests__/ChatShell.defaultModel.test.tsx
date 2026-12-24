import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Model, Provider } from '@my-copilot/shared';
import ChatShell from '../index';
import { useConfigStore } from '../../../store/configStore';
import { useSessionStore } from '../../../store/sessionStore';

vi.mock('../../../api', () => ({
  api: {
    fetchAllModels: vi.fn(),
    fetchProviders: vi.fn(),
    fetchDefaultModel: vi.fn(),
  },
}));
vi.mock('../../Sender', () => ({ default: () => <div data-testid="mock-sender" /> }));
vi.mock('../EmptyChatView', () => ({ default: () => <div data-testid="mock-empty-chat" /> }));
vi.mock('../LoadingChatView', () => ({ default: () => <div data-testid="mock-loading-chat" /> }));
vi.mock('../MessageList', () => ({ default: () => <div data-testid="mock-message-list" /> }));

import { api } from '../../../api';

const providers: Provider[] = [
  {
    id: 'p1',
    name: 'OpenAI Official',
    type: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-1****2345',
    enabled: true,
    apiPathMode: 'auto',
    createdAt: 1,
    updatedAt: 1,
  },
];

const models: Model[] = [
  {
    id: 'm1',
    providerId: 'p1',
    name: 'gpt-4.1',
    displayName: 'GPT-4.1',
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
  },
  {
    id: 'm2',
    providerId: 'p1',
    name: 'gpt-4o',
    displayName: 'GPT-4o',
    enabled: true,
    capabilities: { vision: 'yes', sources: { vision: 'catalog' } },
    createdAt: 2,
    updatedAt: 2,
  },
];

describe('ChatShell zero-session default model initialization (P2-3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useConfigStore.setState({ authToken: 'admin-token', role: 'admin' });
    useSessionStore.setState({
      selectedSessionId: '',
      currentSession: null,
      pendingModelId: null,
      activeJobId: null,
      messagesCache: {},
    });
    vi.mocked(api.fetchAllModels).mockResolvedValue(models);
    vi.mocked(api.fetchProviders).mockResolvedValue(providers);
    vi.mocked(api.fetchDefaultModel).mockResolvedValue({ modelId: 'm2' });
  });

  afterEach(() => {
    cleanup();
  });

  it('auto-selects global default model when landing on / with zero sessions (selectedSessionId === "")', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <ChatShell />
      </MemoryRouter>,
    );

    const trigger = await screen.findByTestId('model-selector-trigger');
    await waitFor(() => {
      expect(trigger.textContent).toContain('GPT-4o');
      expect(trigger.textContent).not.toContain('请选择模型');
      expect(useSessionStore.getState().pendingModelId).toBe('m2');
    });
  });
});
