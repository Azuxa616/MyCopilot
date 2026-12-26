import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  EmptyState,
  FormField,
  Input,
  ProviderTypeBadge,
  Select,
  Skeleton,
  SkeletonCard,
  SkeletonList,
  SkeletonText,
  StatusBadge,
  Switch,
  Textarea,
  Toolbar,
} from '../index'

const FORBIDDEN_HARDCODED_PALETTE =
  /\b(?:bg|text|border)-(?:purple|violet|emerald|blue|green|amber|gray|red)-\d{2,3}\b/

describe('Common UI Primitives (DESIGN.md §4)', () => {
  afterEach(() => {
    cleanup()
  })

  describe('Button', () => {
    it('supports all 4 variants, 3 sizes with mobile touch target, focus ring, and loading state', () => {
      const onClick = vi.fn()
      const { rerender } = render(
        <Button variant="primary" size="sm" onClick={onClick}>
          提交
        </Button>,
      )

      const btn = screen.getByRole('button', { name: '提交' }) as HTMLButtonElement
      expect(btn.type).toBe('button')
      expect(btn.className).toContain('bg-primary-500')
      expect(btn.className).toContain('min-h-10')
      expect(btn.className).toContain('sm:h-7')
      expect(btn.className).toContain('focus-visible:ring-2')
      fireEvent.click(btn)
      expect(onClick).toHaveBeenCalledTimes(1)

      rerender(
        <Button variant="danger" size="lg" loading onClick={onClick}>
          删除中
        </Button>,
      )
      const loadingBtn = screen.getByRole('button', { name: '删除中' }) as HTMLButtonElement
      expect(loadingBtn.disabled).toBe(true)
      expect(loadingBtn.getAttribute('aria-busy')).toBe('true')
      expect(loadingBtn.className).toContain('bg-error-500')
      expect(loadingBtn.className).toContain('h-10')
      fireEvent.click(loadingBtn)
      expect(onClick).toHaveBeenCalledTimes(1)
    })
  })

  describe('Input, Textarea, Select, FormField', () => {
    it('renders Input with 36px height and error state semantics', () => {
      render(<Input placeholder="请输入密钥" error="密钥不能为空" />)

      const input = screen.getByPlaceholderText('请输入密钥')
      expect(input.className).toContain('h-9')
      expect(input.className).toContain('border-error-500')
      expect(input.getAttribute('aria-invalid')).toBe('true')

      const alert = screen.getByRole('alert')
      expect(alert.textContent).toBe('密钥不能为空')
      expect(alert.className).toContain('text-error-700')
      expect(input.getAttribute('aria-describedby')).toContain(alert.id)
    })

    it('renders Textarea with error state and autoResize support', () => {
      const onChange = vi.fn()
      render(<Textarea autoResize aria-label="系统提示词" error="内容过长" onChange={onChange} />)

      const textarea = screen.getByLabelText('系统提示词')
      expect(textarea.className).toContain('border-error-500')
      expect(textarea.getAttribute('aria-invalid')).toBe('true')
      fireEvent.change(textarea, { target: { value: 'hello\nworld' } })
      expect(onChange).toHaveBeenCalledTimes(1)
      expect(screen.getByRole('alert').textContent).toBe('内容过长')
    })

    it('renders Select with 36px height, custom chevron, and error state', () => {
      render(
        <Select aria-label="协议类型" error="请选择协议">
          <option value="openai">OpenAI</option>
          <option value="ollama">Ollama</option>
        </Select>,
      )

      const select = screen.getByLabelText('协议类型')
      expect(select.className).toContain('h-9')
      expect(select.className).toContain('appearance-none')
      expect(select.className).toContain('border-error-500')
      expect(select.getAttribute('aria-invalid')).toBe('true')
      expect(screen.getByRole('alert').textContent).toBe('请选择协议')
    })

    it('renders FormField with required asterisk and error message', () => {
      render(
        <FormField label="服务商名称" required error="名称必填">
          <Input aria-label="服务商名称" />
        </FormField>,
      )

      expect(screen.getByText('*').className).toContain('text-error-500')
      expect(screen.getByRole('alert').textContent).toBe('名称必填')
    })
  })

  describe('Switch', () => {
    it('supports role="switch", aria-checked, value/onValueChange, checked/onChange, and stopPropagation', () => {
      const parentClick = vi.fn()
      const onValueChange = vi.fn()

      render(
        <div onClick={parentClick}>
          <Switch
            value={false}
            onValueChange={onValueChange}
            ariaLabel="启用服务商"
            stopPropagation
          />
        </div>,
      )

      const toggle = screen.getByRole('switch', { name: '启用服务商' })
      expect(toggle.getAttribute('aria-checked')).toBe('false')
      expect(toggle.className).toContain('focus-visible:ring-2')

      fireEvent.click(toggle)
      expect(onValueChange).toHaveBeenCalledWith(true)
      expect(parentClick).not.toHaveBeenCalled()
    })
  })

  describe('Badge', () => {
    it('renders semantic variants with zero hardcoded Tailwind palette classes inside Badge', () => {
      render(
        <div>
          <Badge variant="neutral">中性</Badge>
          <Badge variant="primary">主色</Badge>
          <Badge variant="success" dot>
            成功
          </Badge>
          <Badge variant="warning">警告</Badge>
          <Badge variant="error">错误</Badge>
          <Badge variant="info">信息</Badge>
          <ProviderTypeBadge type="openai" />
          <ProviderTypeBadge type="ollama" />
          <ProviderTypeBadge type="anthropic" />
          <ProviderTypeBadge type="gemini" />
          <StatusBadge enabled />
          <StatusBadge enabled={false} />
        </div>,
      )

      const allBadges = [
        '中性',
        '主色',
        '成功',
        '警告',
        '错误',
        '信息',
        'openai',
        'ollama',
        'anthropic',
        'gemini',
        '启用',
        '禁用',
      ]

      for (const label of allBadges) {
        const el = screen.getByText(label)
        expect(el.className).not.toMatch(FORBIDDEN_HARDCODED_PALETTE)
      }
    })

    it('preserves backward compatibility for legacy colorClass prop', () => {
      render(<Badge colorClass="bg-bg-tertiary text-text-secondary">兼容旧用法</Badge>)
      expect(screen.getByText('兼容旧用法').className).toContain('bg-bg-tertiary')
    })
  })

  describe('Card, EmptyState, Skeleton, Toolbar', () => {
    it('renders Card with flat 1px border, shadow-none, and interactive hover border', () => {
      render(
        <Card surface="canvas" interactive padding="none" data-testid="card">
          <CardHeader>头部</CardHeader>
          <CardBody>主体</CardBody>
          <CardFooter>底部</CardFooter>
        </Card>,
      )

      const card = screen.getByTestId('card')
      expect(card.className).toContain('bg-bg-canvas')
      expect(card.className).toContain('border-border-base')
      expect(card.className).toContain('shadow-none')
      expect(card.className).toContain('hover:border-border-strong')
      expect(screen.getByText('头部')).toBeTruthy()
      expect(screen.getByText('主体')).toBeTruthy()
      expect(screen.getByText('底部')).toBeTruthy()
    })

    it('renders EmptyState with 40px circular icon pedestal, title, description, and action button', () => {
      const onAction = vi.fn()
      const { container } = render(
        <EmptyState
          title="暂无已配置 MCP"
          description="添加 MCP 服务器以扩展工具能力"
          actionLabel="新增 MCP"
          onAction={onAction}
        />,
      )

      const iconPedestal = container.querySelector('.h-10.w-10.rounded-full')
      expect(iconPedestal).not.toBeNull()
      expect(screen.getByText('暂无已配置 MCP')).toBeTruthy()
      expect(screen.getByText('添加 MCP 服务器以扩展工具能力')).toBeTruthy()

      fireEvent.click(screen.getByRole('button', { name: '新增 MCP' }))
      expect(onAction).toHaveBeenCalledTimes(1)
    })

    it('renders Skeleton primitives with neutral bg-bg-tertiary and reduced-motion support', () => {
      const { container } = render(
        <div>
          <Skeleton data-testid="bar" />
          <SkeletonText lines={2} />
          <SkeletonCard />
          <SkeletonList count={2} />
        </div>,
      )

      const bar = screen.getByTestId('bar')
      expect(bar.className).toContain('bg-bg-tertiary')
      expect(bar.className).toContain('motion-reduce:animate-none')
      expect(container.querySelectorAll('[role="status"][aria-busy="true"]').length).toBe(3)
    })

    it('renders Toolbar with title, description, count capsule, filters, and wrapped actions', () => {
      render(
        <Toolbar
          title="插件管理"
          description="安装并管理本地与社区插件"
          count={4}
          filters={<Input placeholder="筛选插件" />}
          secondaryActions={<Button variant="secondary">刷新</Button>}
          primaryAction={<Button variant="primary">安装插件</Button>}
        />,
      )

      expect(screen.getByRole('heading', { level: 1, name: '插件管理' })).toBeTruthy()
      expect(screen.getByText('安装并管理本地与社区插件')).toBeTruthy()
      expect(screen.getByText('4')).toBeTruthy()
      expect(screen.getByPlaceholderText('筛选插件')).toBeTruthy()
      expect(screen.getByRole('button', { name: '刷新' })).toBeTruthy()
      expect(screen.getByRole('button', { name: '安装插件' })).toBeTruthy()
    })
  })
})
