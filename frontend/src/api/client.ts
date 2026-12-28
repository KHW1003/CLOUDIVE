import createClient from 'openapi-fetch'
import type { components, paths } from './schema'

export type Schema = components['schemas']

/** 서버가 돌려준 오류. 화면에는 detail 을 그대로 보여 준다 (API 설계서 2.2) */
export class ApiProblem extends Error {
  readonly status: number
  readonly code: string
  readonly fields: Schema['FieldProblem'][]

  constructor(status: number, code: string, detail: string, fields: Schema['FieldProblem'][] = []) {
    super(detail)
    this.name = 'ApiProblem'
    this.status = status
    this.code = code
    this.fields = fields
  }
}

export const api = createClient<paths>({ baseUrl: location.origin })

const CRASHED = '잠시 문제가 생겼습니다. 다시 시도해 주십시오.'

/** API 를 부르고 내용만 꺼낸다. 오류면 ApiProblem 을 던진다. 예: await take(api.GET('/api/me')) */
export async function take<T>(
  call: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  let result
  try {
    result = await call
  } catch {
    throw new ApiProblem(0, 'network', '서버에 연결하지 못했습니다. 잠시 뒤에 다시 시도해 주십시오.')
  }
  if (result.response.ok) return result.data as T
  const body = result.error as Partial<Schema['Problem']> | undefined
  throw new ApiProblem(
    result.response.status,
    body?.code ?? 'server_error',
    body?.detail ?? CRASHED,
    body?.fields,
  )
}
