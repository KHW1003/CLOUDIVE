import { describe, expect, it } from 'vitest'
import { ApiProblem, take } from './client'

const caught = (call: Parameters<typeof take>[0]): Promise<ApiProblem> => take(call).then(
  () => expect.unreachable('오류가 나야 합니다.'),
  (error) => error,
)
const fail = (status: number, error?: unknown) =>
  caught(Promise.resolve({ error, response: new Response(null, { status }) }))

describe('서버 오류를 한 모양으로 바꾼다', () => {
  it('성공하면 내용만 꺼낸다', async () => {
    expect(await take(Promise.resolve({ data: 7, response: new Response() }))).toBe(7)
  })
  it('서버가 보낸 문구와 코드를 그대로 쓴다', async () => {
    const error = await fail(409, { code: 'already_handled', detail: '이미 처리된 요청서입니다.' })
    expect(error).toBeInstanceOf(ApiProblem)
    expect(error).toMatchObject({ status: 409, code: 'already_handled', message: '이미 처리된 요청서입니다.' })
  })
  it('약속한 모양이 아니면 공통 문구를 쓴다', async () => {
    expect((await fail(502, '<html>')).message).toBe('잠시 문제가 생겼습니다. 다시 시도해 주십시오.')
  })
  it('서버에 닿지 못하면 알려 준다', async () => {
    const error = await caught(Promise.reject(new TypeError('fetch failed')))
    expect(error.code).toBe('network')
  })
})
