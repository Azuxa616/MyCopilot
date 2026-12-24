import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import type { Model, Provider } from '@my-copilot/shared';
import ModelSelectorPopover from '../ModelSelectorPopover';

const providers: Record<string, Provider> = {
  p1: {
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
  p2: {
    id: 'p2',
    name: 'DeepSeek',
    type: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'sk-2****6789',
    enabled: true,
    apiPathMode: 'auto',
    createdAt: 1,
    updatedAt: 1,
  },
  p3: {
    id: 'p3',
    name: 'Disabled SiliconFlow',
    type: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    apiKey: '',
    enabled: false,
    apiPathMode: 'auto',
    createdAt: 1,
    updatedAt: 1,
  },
};

const models: Model[] = [
  {
    id: 'm1',
    providerId: 'p1',
    name: 'gpt-4o',
    displayName: 'GPT-4o',
    enabled: true,
    capabilities: { vision: 'yes', sources: { vision: 'catalog' } },
    createdAt: 1,
    updatedAt: 1,
  },
  {
    id: 'm2',
    providerId: 'p2',
    name: 'deepseek-chat',
    displayName: 'DeepSeek V3',
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
  },
  {
    id: 'm3',
    providerId: 'p1',
    name: 'gpt-disabled',
    enabled: false,
    createdAt: 1,
    updatedAt: 1,
  },
  {
    id: 'm4',
    providerId: 'p3',
    name: 'hidden-model',
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
  },
];

describe('ModelSelectorPopover', () => {
  afterEach(() => {
    cleanup();
  });

  it('groups enabled models by enabled providers, filters out disabled items, supports search & keyboard nav', () => {
    const onSelect = vi.fn();
    const onOpenSettings = vi.fn();

    render(
      <ModelSelectorPopover
        models={models}
        providersMap={providers}
        selectedModelId="m1"
        defaultModelId="m1"
        onSelect={onSelect}
        onOpenSettings={onOpenSettings}
      />,
    );

    const trigger = screen.getByTestId('model-selector-trigger');
    expect(trigger.textContent).toContain('OpenAI Official');
    expect(trigger.textContent).toContain('GPT-4o');
    expect(trigger.textContent).toContain('视觉');

    fireEvent.click(trigger);

    const popover = screen.getByTestId('model-selector-popover');
    expect(popover.textContent).toContain('OpenAI Official');
    expect(popover.textContent).toContain('DeepSeek');
    expect(popover.textContent).toContain('默认');
    // Disabled provider and disabled model are hidden
    expect(popover.textContent).not.toContain('Disabled SiliconFlow');
    expect(popover.textContent).not.toContain('hidden-model');
    expect(popover.textContent).not.toContain('gpt-disabled');

    // Keyboard ArrowDown updates aria-activedescendant and Enter selects focused item
    const searchInput = screen.getByLabelText('搜索模型');
    expect(searchInput.getAttribute('aria-activedescendant')).toBe('model-option-m1');
    fireEvent.keyDown(searchInput, { key: 'ArrowDown' });
    expect(searchInput.getAttribute('aria-activedescendant')).toBe('model-option-m2');

    // Search filters down to DeepSeek
    fireEvent.change(searchInput, { target: { value: 'deepseek' } });
    expect(popover.textContent).toContain('DeepSeek V3');
    expect(popover.textContent).not.toContain('GPT-4o');

    // Keyboard Enter selects focused item
    fireEvent.keyDown(searchInput, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith('m2');
  });

  it('shows empty state CTA and navigates to /settings/providers when no active models exist', () => {
    const onSelect = vi.fn();
    const onOpenSettings = vi.fn();

    render(
      <ModelSelectorPopover
        models={[]}
        providersMap={{}}
        selectedModelId={null}
        defaultModelId={null}
        onSelect={onSelect}
        onOpenSettings={onOpenSettings}
      />,
    );

    const trigger = screen.getByTestId('model-selector-trigger');
    expect(trigger.textContent).toContain('暂无可用模型');

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: '前往配置模型服务' }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });
});
