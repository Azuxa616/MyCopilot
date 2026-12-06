import type { ToolApproval } from '@my-copilot/shared';
import { ASK_USER_MAX_TIMEOUT_MS, ASK_USER_TIMEOUT_CONFIG_KEY } from '@my-copilot/shared';
import { createToolApproval, getToolApproval, settleToolApproval } from '../repo/tool-approval.js';
import * as config from '../repo/config.js';

const DEFAULT_CONFIRMATION_TIMEOUT_MS = 300_000;
const MAX_SET_TIMEOUT_MS = 2_147_483_647;
const CONFIRMATION_CACHE_TTL_MS = 30 * 60 * 1000;
const EXPIRED_QUESTION_PAYLOAD = '{"status":"expired","answers":[]}';
const CANCELLED_QUESTION_PAYLOAD = '{"status":"cancelled","answers":[]}';

interface ApprovalWaiter {
  resolve: (approved: boolean, payload?: string) => void;
  timer?: ReturnType<typeof setTimeout>;
  removeAbortListener: () => void;
}

export interface RequestToolApprovalParams {
  approval: Omit<ToolApproval, 'approvalId' | 'state' | 'expiresAt' | 'createdAt' | 'updatedAt'>;
  signal?: AbortSignal;
  timeoutMs?: number;
  onRequired: (approval: ToolApproval) => void | Promise<void>;
  onSettled?: (approval: ToolApproval) => void | Promise<void>;
}

const approvalWaiters = new Map<string, ApprovalWaiter>();
const sessionConfirmations = new Map<string, number>();

export function isConfirmedThisSession(cacheKey: string): boolean {
  const expiresAt = sessionConfirmations.get(cacheKey);
  if (expiresAt === undefined) return false;
  if (expiresAt <= Date.now()) {
    sessionConfirmations.delete(cacheKey);
    return false;
  }
  return true;
}

export function markConfirmedThisSession(cacheKey: string): void {
  sessionConfirmations.set(cacheKey, Date.now() + CONFIRMATION_CACHE_TTL_MS);
}

export function clearSessionConfirmations(sessionId: string): void {
  const prefix = `${sessionId}:`;
  for (const key of sessionConfirmations.keys()) {
    if (key.startsWith(prefix)) sessionConfirmations.delete(key);
  }
}

export function clearToolConfirmations(toolId: string): void {
  const marker = `:${toolId}:`;
  for (const key of sessionConfirmations.keys()) {
    if (key.includes(marker)) sessionConfirmations.delete(key);
  }
}

export function cancelToolApprovalsForSession(sessionId: string): void {
  clearSessionConfirmations(sessionId);
  for (const approvalId of [...approvalWaiters.keys()]) {
    const approval = getToolApproval(approvalId);
    if (approval?.sessionId !== sessionId) continue;
    const cancelled = settleToolApproval(approvalId, 'cancelled');
    if (cancelled) approvalWaiters.get(approvalId)?.resolve(false, questionPayload(approval, CANCELLED_QUESTION_PAYLOAD));
  }
}

export function hasActiveApprovalWaiter(approvalId: string): boolean {
  return approvalWaiters.has(approvalId);
}

export async function requestToolApproval(params: RequestToolApprovalParams): Promise<boolean> {
  const result = await waitForApproval(params, params.timeoutMs ?? DEFAULT_CONFIRMATION_TIMEOUT_MS);
  return result.approved;
}

export async function requestUserQuestion(params: RequestToolApprovalParams): Promise<string> {
  const configured = config.get(ASK_USER_TIMEOUT_CONFIG_KEY);
  const timeoutMs = configured === undefined ? 0 : Number(configured);
  const validTimeout = Number.isInteger(timeoutMs) && timeoutMs > 0
    ? Math.min(timeoutMs, ASK_USER_MAX_TIMEOUT_MS)
    : 0;
  const result = await waitForApproval(params, validTimeout, EXPIRED_QUESTION_PAYLOAD);
  return result.payload ?? CANCELLED_QUESTION_PAYLOAD;
}

interface WaitResult {
  approved: boolean;
  payload?: string;
}

interface SettledApprovalResult {
  approved: boolean;
  settled: ToolApproval;
  payload?: string;
}

async function waitForApproval(
  params: RequestToolApprovalParams,
  timeoutMs: number,
  expiredPayload?: string,
): Promise<WaitResult> {
  const boundedTimeoutMs = timeoutMs > 0 ? Math.min(timeoutMs, MAX_SET_TIMEOUT_MS) : 0;
  const approval = createToolApproval({
    ...params.approval,
    expiresAt: boundedTimeoutMs === 0 ? 0 : Date.now() + boundedTimeoutMs,
  });

  let settledResult: SettledApprovalResult | null = null;
  let resolveWait: ((result: SettledApprovalResult) => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const removeAbortListener = (): void => {
    params.signal?.removeEventListener('abort', onAbort);
  };

  const cleanup = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    removeAbortListener();
    approvalWaiters.delete(approval.approvalId);
  };

  const recordSettlement = (approved: boolean, settled: ToolApproval, payload?: string): void => {
    if (settledResult !== null) return;
    const outcome: SettledApprovalResult = {
      approved,
      settled,
      ...(payload === undefined ? {} : { payload }),
    };
    settledResult = outcome;
    cleanup();
    resolveWait?.(outcome);
  };

  const onAbort = (): void => {
    const cancelled = settleToolApproval(approval.approvalId, 'cancelled');
    if (cancelled) {
      recordSettlement(
        false,
        cancelled,
        expiredPayload === undefined ? undefined : CANCELLED_QUESTION_PAYLOAD,
      );
    }
  };

  if (boundedTimeoutMs > 0) {
    timer = setTimeout(() => {
      const expired = settleToolApproval(approval.approvalId, 'expired');
      if (expired) {
        recordSettlement(false, expired, expiredPayload);
      }
    }, boundedTimeoutMs);
  }

  params.signal?.addEventListener('abort', onAbort, { once: true });

  // 在 await onRequired 之前完成 waiter 注册，防止快路径请求先于注册结算导致 payload 丢失。
  approvalWaiters.set(approval.approvalId, {
    resolve: (approved, payload) => {
      const settled = getToolApproval(approval.approvalId);
      if (settled) {
        recordSettlement(approved, settled, payload);
      }
    },
    ...(timer === undefined ? {} : { timer }),
    removeAbortListener,
  });

  try {
    await params.onRequired(approval);
  } catch (error) {
    cleanup();
    settleToolApproval(approval.approvalId, 'cancelled');
    throw error;
  }

  if (settledResult === null && params.signal?.aborted) {
    onAbort();
  }

  const finalOutcome = settledResult ?? await new Promise<SettledApprovalResult>((resolve) => {
    resolveWait = resolve;
    if (settledResult !== null) {
      resolve(settledResult);
    }
  });

  await params.onSettled?.(finalOutcome.settled);
  return {
    approved: finalOutcome.approved,
    ...(finalOutcome.payload === undefined ? {} : { payload: finalOutcome.payload }),
  };
}

export function resolveToolApproval(approvalId: string, approved: boolean, payload?: string): ToolApproval | undefined {
  const settled = settleToolApproval(approvalId, approved ? 'approved' : 'rejected');
  if (!settled) return undefined;
  approvalWaiters.get(approvalId)?.resolve(approved, payload);
  return settled;
}

export function getPendingToolApproval(approvalId: string): ToolApproval | undefined {
  const approval = getToolApproval(approvalId);
  return approval?.state === 'pending' ? approval : undefined;
}

export function clearPendingConfirmations(): void {
  for (const approvalId of [...approvalWaiters.keys()]) {
    const approval = getToolApproval(approvalId);
    const cancelled = settleToolApproval(approvalId, 'cancelled');
    if (cancelled) approvalWaiters.get(approvalId)?.resolve(false, questionPayload(approval, CANCELLED_QUESTION_PAYLOAD));
  }
  approvalWaiters.clear();
  sessionConfirmations.clear();
}

function questionPayload(approval: ToolApproval | undefined, payload: string): string | undefined {
  return approval?.tool.name === 'ask_user' ? payload : undefined;
}
