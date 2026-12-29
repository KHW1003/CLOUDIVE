/** S-12 AI 호출 기록. 언제 무엇에 썼고 얼마가 들었는지, 실패한 것은 무엇인지 */
import { useState } from 'react'
import { DayLine } from '@/components/charts/DayLine'
import { DataTable } from '@/components/DataTable'
import { Dialog } from '@/components/Dialog'
import { RowLink, Seg, Select } from '@/components/Filters'
import { Figure } from '@/components/PageHead'
import type { DayCost } from '@/lib/cost'
import { cost, dateTime, monthDay } from '@/lib/format'

export type LlmCall = {
  id: string
  /** 서버의 UTC 시각 */
  at: string
  use: string
  model: string
  prompt: string
  seconds: number
  ok: boolean
  tokens: number
  cost: number
  /** 보낸 글과 받은 글. 실패했으면 받은 글 대신 이유가 온다 */
  sent: string
  received: string
}

export type CallQuery = { date: string; use: string; result: 'all' | 'ok' | 'failed' }

type Props = {
  query: CallQuery
  onChange: (query: CallQuery) => void
  baseDate: string
  /** 고른 날의 합계 */
  total: { calls: number; failed: number; tokens: number; cost: number }
  /** 날짜별 비용 */
  days: DayCost[]
  uses: string[]
  rows: LlmCall[]
}

export function LlmCallsView({ query, onChange, baseDate, total, days, uses, rows }: Props) {
  const [opened, setOpened] = useState<LlmCall | null>(null)
  const set = (part: Partial<CallQuery>) => onChange({ ...query, ...part })
  return (
    <>
      <header className="call-summary">
        <div>
          <p>{monthDay(query.date)}에 AI를 부른 횟수</p>
          <div className="call-result">
            <strong>{cost(total.calls)}번</strong>
            <h1>{total.failed > 0 ? `${total.failed}번은 실패했습니다.` : '모두 성공했습니다.'}</h1>
          </div>
          <p>이날 든 비용은 {cost(total.cost)}, 토큰은 {cost(total.tokens)}개입니다.</p>
        </div>
        <Figure title="AI에 쓴 하루 비용">
          <DayLine days={days} />
        </Figure>
      </header>
      <section>
        <h2>부른 기록</h2>
        <div className="tools">
          <Seg
            label="결과"
            value={query.result}
            onChange={(result) => set({ result })}
            options={[
              { value: 'all', label: '전체' },
              { value: 'ok', label: '성공' },
              { value: 'failed', label: '실패' },
            ]}
          />
          <Select
            label="쓰임"
            value={query.use}
            onChange={(use) => set({ use })}
            options={[
              { value: '', label: '모든 쓰임' },
              ...uses.map((use) => ({ value: use, label: use })),
            ]}
          />
          <label className="date">
            날짜{' '}
            <input
              type="date"
              value={query.date}
              min={days[0]?.date}
              max={baseDate}
              onChange={({ target }) => target.value && target.validity.valid && set({ date: target.value })}
            />
          </label>
        </div>
        {rows.length === 0 ? (
          <div className="none">
            <p>AI를 부른 기록이 없습니다.</p>
          </div>
        ) : (
          <DataTable
            caption="AI를 부른 기록"
            rows={rows}
            rowKey={(row) => row.id}
            columns={[
              { label: '부른 시각', mobile: 'detail', cell: (row) => dateTime(row.at).slice(11) },
              {
                label: '쓰임',
                mobile: 'name',
                cell: (row) => <RowLink onOpen={() => setOpened(row)}>{row.use}</RowLink>,
              },
              { label: '결과', mobile: 'result', cell: (row) => (row.ok ? '성공' : <b>실패</b>) },
              {
                label: '모델과 프롬프트',
                mobile: 'detail',
                cell: (row) => (
                  <span className="two-lines">
                    {row.model}
                    <small>{row.prompt}</small>
                  </span>
                ),
              },
              {
                label: '걸린 시간',
                mobile: 'detail',
                number: true,
                cell: (row) => `${row.seconds.toFixed(1)}초`,
              },
              { label: '토큰', mobile: 'labeled', number: true, cell: (row) => cost(row.tokens) },
              {
                label: '비용',
                mobile: 'value',
                number: true,
                cell: (row) => <><span className="mobile-label">비용 </span>{cost(row.cost)}</>,
              },
            ]}
          />
        )}
      </section>
      {opened && (
        <Dialog title={`${opened.use}, ${dateTime(opened.at)}`} onClose={() => setOpened(null)}>
          <dl className="call-details">
            <div>
              <dt>결과</dt>
              <dd>{opened.ok ? '성공' : <b>실패</b>}</dd>
            </div>
            <div>
              <dt>걸린 시간</dt>
              <dd>{opened.seconds.toFixed(1)}초</dd>
            </div>
            <div>
              <dt>토큰</dt>
              <dd>{cost(opened.tokens)}</dd>
            </div>
            <div>
              <dt>비용</dt>
              <dd>{cost(opened.cost)}</dd>
            </div>
          </dl>
          <h3>보낸 글</h3>
          <pre>{opened.sent}</pre>
          <h3>{opened.ok ? '받은 글' : '실패한 이유'}</h3>
          <pre>{opened.received}</pre>
        </Dialog>
      )}
    </>
  )
}
