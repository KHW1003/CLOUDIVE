/** S-12 AI 호출 기록 (담당 세환). 여기의 날짜는 기준일이 아니라 실제로 부른 날이다 */
import { keepPreviousData, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, take, type Schema } from '@/api/client'
import { QueryView } from '@/components/PageState'
import { LlmCallsView, type CallQuery, type LlmCall } from './LlmCallsView'

type Detail = Schema['LlmCallDetailOut']

const USE: Record<Detail['purpose'], string> = {
  investigate: '원인 조사',
  request_draft: '요청서 초안',
  briefing: '오늘의 브리핑',
  monthly: '월간 요약',
}
const SIZE = 100

/** 보낸 글과 받은 글. 기록은 바뀌지 않으므로 한 번만 부른다 */
const detailQuery = (id: number) => ({
  queryKey: ['llm-calls', 'detail', id],
  queryFn: () => take(api.GET('/api/llm-calls/{call_id}', { params: { path: { call_id: id } } })),
  staleTime: Infinity,
})

/** 줄을 누르면 바로 글이 보이도록 그날의 글까지 모두 부른다. shortcut: 하루 수백 번을 넘으면 누를 때 부르게 바꾼다 */
async function takeAll(client: QueryClient, { date, use, result }: CallQuery) {
  const purpose = (Object.keys(USE) as Detail['purpose'][]).find((key) => USE[key] === use)
  const ok = result === 'all' ? undefined : result === 'ok'
  const calls: Detail[] = []
  for (let page = 1; ; page++) {
    const { items, total } = await take(
      api.GET('/api/llm-calls', { params: { query: { date, purpose, ok, page, size: SIZE } } }),
    )
    calls.push(...(await Promise.all(items.map(({ id }) => client.fetchQuery(detailQuery(id))))))
    if (items.length < SIZE || calls.length >= total) return calls
  }
}

/** 실패했으면 이유를 먼저, 받은 글이 있으면 그 아래에 적는다 */
function receivedOf({ ok, status, output, error_message }: Detail) {
  if (ok) return output ?? ''
  const reason = status === 'timeout' ? '시간 안에 답이 오지 않아 멈췄습니다.' : error_message
  return [reason ?? '이유가 남아 있지 않습니다.', output && `받은 글\n${output}`]
    .filter(Boolean)
    .join('\n\n')
}

const toRow = (call: Detail): LlmCall => ({
  id: String(call.id),
  at: call.called_at,
  use: USE[call.purpose],
  model: call.model,
  prompt: `프롬프트 ${call.prompt_version}`,
  seconds: call.seconds,
  ok: call.ok,
  tokens: call.tokens ?? 0,
  cost: call.cost ?? 0,
  sent: call.input,
  received: receivedOf(call),
})

export function LlmCallsPage() {
  const usage = useQuery({
    queryKey: ['llm-calls', 'usage'],
    queryFn: () => take(api.GET('/api/llm-usage')),
  })
  return <QueryView query={usage}>{({ items }) => <Calls days={items} />}</QueryView>
}

function Calls({ days }: { days: Schema['LlmUsageDay'][] }) {
  const client = useQueryClient()
  // 서버가 준 마지막 날이 오늘이다
  const today = days.at(-1)!
  const [query, setQuery] = useState<CallQuery>({ date: today.date, use: '', result: 'all' })
  const calls = useQuery({
    queryKey: ['llm-calls', 'list', query],
    queryFn: () => takeAll(client, query),
    placeholderData: keepPreviousData,
  })
  return (
    <QueryView query={calls}>
      {(rows) => (
        <LlmCallsView
          query={query}
          onChange={setQuery}
          baseDate={today.date}
          total={days.find(({ date }) => date === query.date) ?? today}
          days={days}
          uses={Object.values(USE)}
          rows={rows.map(toRow)}
        />
      )}
    </QueryView>
  )
}
