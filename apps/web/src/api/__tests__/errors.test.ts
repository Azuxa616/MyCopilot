import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  BusinessError,
  HttpError,
  NO_AUTH_TOKEN_MESSAGE,
  NetworkError,
  StreamError,
  TimeoutError,
  getErrorCode,
  getErrorMessage,
  isAuthTokenMissingError,
} from '../errors'
import { handleApiError } from '../../utils/errorHandler'
import { showMessageAlert } from '../../components/common/Alert/alertUtils'

describe('401 / No auth token error localization (#31)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('maps BusinessError 401 / No auth token to friendly Chinese message without mutating error code', () => {
    const err = new BusinessError('No auth token', 401, 'No auth token')
    expect(err.code).toBe(401)
    expect(err.businessMessage).toBe('No auth token')
    expect(getErrorCode(err)).toBe(401)
    expect(isAuthTokenMissingError(err)).toBe(true)
    expect(getErrorMessage(err)).toBe(NO_AUTH_TOKEN_MESSAGE)
    expect(NO_AUTH_TOKEN_MESSAGE).toBe('访问凭证缺失或无效，请前往「通用设置」重新填写 AUTH_TOKEN')
  })

  it('maps HttpError 401, ApiError 401, and plain No auth token errors to friendly Chinese message', () => {
    expect(getErrorMessage(new HttpError('HTTP 401: Unauthorized', 401))).toBe(
      NO_AUTH_TOKEN_MESSAGE,
    )
    expect(getErrorMessage(new ApiError('No auth token', 401))).toBe(NO_AUTH_TOKEN_MESSAGE)
    expect(getErrorMessage(new Error('No auth token'))).toBe(NO_AUTH_TOKEN_MESSAGE)
    expect(getErrorMessage('No auth token')).toBe(NO_AUTH_TOKEN_MESSAGE)
  })

  it('preserves existing error message behavior for non-auth errors', () => {
    expect(getErrorMessage(new BusinessError('bad req', 422, '模型名称重复'))).toBe('模型名称重复')
    expect(getErrorMessage(new HttpError('HTTP 500: Internal Server Error', 500))).toBe(
      'HTTP 500: Internal Server Error',
    )
    expect(getErrorMessage(new TimeoutError(5000))).toBe('请求超时（5000ms）')
    expect(getErrorMessage(new NetworkError('Failed to fetch'))).toBe('Failed to fetch')
    expect(getErrorMessage(null)).toBe('发生未知错误，请稍后重试')
  })

  it('handleApiError surfaces friendly Chinese toast for 401 / No auth token and preserves other handlers', () => {
    const errorSpy = vi.spyOn(showMessageAlert, 'error').mockImplementation(() => {})

    handleApiError(new BusinessError('No auth token', 401, 'No auth token'))
    expect(errorSpy).toHaveBeenLastCalledWith(NO_AUTH_TOKEN_MESSAGE)

    handleApiError(new HttpError('HTTP 401: Unauthorized', 401))
    expect(errorSpy).toHaveBeenLastCalledWith(NO_AUTH_TOKEN_MESSAGE)

    handleApiError(new BusinessError('bad', 400, '参数非法'))
    expect(errorSpy).toHaveBeenLastCalledWith('参数非法')

    handleApiError(new NetworkError('offline'))
    expect(errorSpy).toHaveBeenLastCalledWith('网络连接失败，请检查网络后重试')

    handleApiError(new HttpError('HTTP 500', 500))
    expect(errorSpy).toHaveBeenLastCalledWith('服务器错误，请稍后重试')

    handleApiError(new StreamError('eof'))
    expect(errorSpy).toHaveBeenLastCalledWith('流式响应中断，请重试')
  })
})
