/**
 * Global API error handler
 *
 * Provides unified error handling for API calls:
 * - 401 / No auth token → friendly Chinese guidance toast
 * - NetworkError → show network error alert
 * - BusinessError → show business error message
 * - HttpError 4xx → show business error message
 * - HttpError 5xx → show server error message
 * - StreamError → show stream interrupted alert
 */

import {
    BusinessError,
    NetworkError,
    HttpError,
    StreamError,
    NO_AUTH_TOKEN_MESSAGE,
    getErrorMessage,
    isAuthTokenMissingError,
} from '../api/errors';
import { showMessageAlert } from '../components/common/Alert/alertUtils';

export function handleApiError(err: unknown): void {
    // 401 / 缺失访问凭证统一提示友好中文引导（Issue #31）
    if (isAuthTokenMissingError(err)) {
        showMessageAlert.error(NO_AUTH_TOKEN_MESSAGE);
        return;
    }

    // Network errors
    if (err instanceof NetworkError) {
        showMessageAlert.error('网络连接失败，请检查网络后重试');
        return;
    }

    // Business errors
    if (err instanceof BusinessError) {
        showMessageAlert.error(getErrorMessage(err));
        return;
    }

    // HTTP errors
    if (err instanceof HttpError) {
        // 4xx client errors - show business message
        if (err.status >= 400 && err.status < 500) {
            const message =
                typeof err.responseBody === 'string'
                    ? err.responseBody
                    : err.message;
            showMessageAlert.error(message || '请求参数错误');
            return;
        }

        // 5xx server errors
        if (err.status >= 500) {
            showMessageAlert.error('服务器错误，请稍后重试');
            return;
        }
    }

    // Stream errors
    if (err instanceof StreamError) {
        showMessageAlert.error('流式响应中断，请重试');
        return;
    }

    // Unknown errors
    console.error('Unhandled API error:', err);
    showMessageAlert.error('发生未知错误，请稍后重试');
}
