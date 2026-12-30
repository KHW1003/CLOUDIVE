/** S-14 설정. 공용 설정은 작성자에게만, 화면 모드와 도시 그래픽은 모두에게 보인다 */
import { useState, type ReactNode } from 'react'
import { RuleChart, type Rules, type RuleSpot } from '@/components/charts/RuleChart'
import { Button } from '@/components/Button'
import { ConfirmDialog } from '@/components/Dialog'
import { Seg } from '@/components/Filters'
import { GradeLabel } from '@/components/Labels'
import { Decide, Figure, PageHead } from '@/components/PageHead'
import { monthDay } from '@/lib/format'
import { has3D, setGraphic, useGraphic } from '@/lib/look'
import type { Theme } from '@/lib/theme'
import {
  changedKeys,
  DEFAULTS,
  hourText,
  problemsOf,
  rulesOf,
  SETTING_NAME,
  settingText,
  type Settings,
} from './rules'

export type SettingChange = { who: string; date: string; before: Settings; after: Settings }
type Counts = { warning: number; caution: number }

type Common = {
  saved: Settings
  /** 저장하거나 되돌린 기록. 최근 것부터 */
  changes: SettingChange[]
  /** 오늘 비용이 늘어난 곳. 등급은 여기서 새 기준으로 다시 매긴다 */
  spots: Omit<RuleSpot, 'grade'>[]
  /** 최근 28일에 지금 기준과 새 기준을 대 보았을 때의 건수 */
  counts: { current: Counts; next: Counts }
  /** 새 기준을 바르게 넣을 때마다 부른다. 건수를 다시 세는 데 쓴다 */
  onEdit: (settings: Settings) => void
  onSave: (settings: Settings) => void
}

/** 화면 모드는 저장할 곳이 있을 때만 준다 */
type Props = { theme?: Theme; onTheme?: (theme: Theme) => void; common?: Common }

function PersonalSettings({ theme, onTheme }: Omit<Props, 'common'>) {
  const graphic = useGraphic()
  return (
    <section>
      <h2>개인 설정</h2>
      {theme && onTheme && (
        <div className="setting">
          <span>화면 모드</span>
          <Seg
            label="화면 모드"
            value={theme}
            onChange={onTheme}
            options={[
              { value: 'light', label: '밝게' },
              { value: 'dark', label: '어둡게' },
              { value: 'system', label: '기기 설정 따르기' },
            ]}
          />
        </div>
      )}
      <div className="setting">
        <span>
          도시 그래픽
          <small>
            {graphic === 'strong' && !has3D()
              ? '이 브라우저에서는 강함을 쓸 수 없어 중간으로 보여 줍니다.'
              : '3D 모델 강도'}
          </small>
        </span>
        <Seg
          label="도시 그래픽"
          value={graphic}
          onChange={setGraphic}
          options={[
            { value: 'weak', label: '약함' },
            { value: 'middle', label: '중간' },
            { value: 'strong', label: '강함' },
          ]}
        />
      </div>
    </section>
  )
}

export function SettingsView({ theme, onTheme, common }: Props) {
  const personal = <PersonalSettings theme={theme} onTheme={onTheme} />
  return common ? (
    <CommonSettings {...common} personal={personal} />
  ) : (
    <>
      <PageHead title="설정" />
      {personal}
    </>
  )
}

function CommonSettings({ saved, changes, spots, counts, onEdit, onSave, personal }: Common & { personal: ReactNode }) {
  const [now, setNow] = useState(saved)
  const [resetting, setResetting] = useState(false)
  const problems = problemsOf(now)
  const changed = changedKeys(saved, now)
  const wrong = Object.keys(problems).length > 0
  // 잘못 넣은 동안에는 저장된 기준으로 그린다
  const rules = rulesOf(wrong ? saved : now)
  const edit = (next: Settings) => {
    setNow(next)
    if (Object.keys(problemsOf(next)).length === 0) onEdit(next)
  }
  const over = (spot: { rate: number; share: number }, grade: keyof Rules) =>
    spot.rate >= rules[grade].rate && spot.share >= rules[grade].share

  const gradeOf = (spot: { rate: number; share: number }) =>
    over(spot, 'warning') ? 'warning' : over(spot, 'caution') ? 'caution' : null
  const hits = {
    warning: spots.filter((spot) => gradeOf(spot) === 'warning'),
    caution: spots.filter((spot) => gradeOf(spot) === 'caution'),
  }

  /** 숫자를 넣는 칸 하나 */
  const number = (key: Exclude<keyof Settings, 'bundle' | 'hour'>, unit?: string) => {
    const value = now[key]
    return (
      <label className="number-box">
        <input
          type="number"
          inputMode="numeric"
          placeholder={key === 'limit' ? '정하지 않음' : undefined}
          aria-label={SETTING_NAME[key]}
          aria-invalid={key in problems || undefined}
          aria-describedby={problems[key] ? `setting-error-${key}` : undefined}
          value={value === null || Number.isNaN(value) ? '' : value}
          onChange={({ target }) =>
            edit({
              ...now,
              [key]: key === 'limit' && target.value === '' ? null : target.valueAsNumber,
            })
          }
        />
        {unit}
      </label>
    )
  }
  const problem = (key: keyof Settings) =>
    problems[key] && (
      <p id={`setting-error-${key}`} className="field-error" role="alert">
        {SETTING_NAME[key]}: {problems[key]}
      </p>
    )
  const save = (settings: Settings) => {
    edit(settings)
    onSave(settings)
  }

  return (
    <>
      <PageHead
        title="비용이 얼마나 늘면 알릴지 정합니다."
        sub="저장하면 다음 탐지와 다음 요청서부터 씁니다."
      />
      <div className="settings-layout">
        <div>
          <section>
            <h2 className="sr-only">알림 기준</h2>
            {(
              [
                ['warning', '경고', 'warningRate', 'warningShare'],
                ['caution', '주의', 'cautionRate', 'cautionShare'],
              ] as const
            ).map(([grade, name, rateKey, shareKey]) => (
              <div key={grade} className="rule-card">
                <h3>
                  <GradeLabel grade={grade} />
                </h3>
                <p>
                  평소보다 {number(rateKey, '%')} 이상 늘고, 전체 증가액의 {number(shareKey, '%')}{' '}
                  이상이면 {name}로 알립니다.
                </p>
                {problem(rateKey)}
                {problem(shareKey)}
                <p className="rule-hit">
                  {wrong ? '저장된 기준이면' : '이 기준이면'} 오늘 <b>{hits[grade].length}건</b>
                  {hits[grade].length > 0 && ` · ${hits[grade].map((spot) => spot.name).join(', ')}`}
                </p>
              </div>
            ))}
            <div className="setting">
              <span>
                {SETTING_NAME.limit}
                <small>늘어난 비용이 이보다 적으면 알리지 않습니다.</small>
              </span>
              {number('limit')}
            </div>
            {problem('limit')}
          </section>
        </div>
        <section>
          <h2>알리는 방법</h2>
          <div className="setting">
            <span>알림 시각</span>
            <select
              aria-label={SETTING_NAME.hour}
              value={now.hour}
              onChange={(event) => edit({ ...now, hour: Number(event.target.value) })}
            >
              {Array.from({ length: 24 }, (_, hour) => (
                <option key={hour} value={hour}>
                  {hourText(hour)}
                </option>
              ))}
            </select>
          </div>
          <div className="setting">
            <span>주의는 하루 한 번 묶어서 알리기</span>
            <Seg
              label={SETTING_NAME.bundle}
              value={now.bundle ? 'on' : 'off'}
              onChange={(value) => edit({ ...now, bundle: value === 'on' })}
              options={[
                { value: 'on', label: '켬' },
                { value: 'off', label: '끔' },
              ]}
            />
          </div>
          <div className="setting">
            <span>열지 않은 경고를 다시 알리는 간격</span>
            {number('remindDays', '일')}
          </div>
          {problem('remindDays')}
          <div className="setting">
            <span>요청서의 회신 기한</span>
            {number('dueDays', '일')}
          </div>
          {problem('dueDays')}
        </section>
        <div className="stay">
          <Figure
            title={wrong ? '입력 오류로 새 기준을 반영하지 못했습니다' : '이 기준이면 무엇을 알리나'}
            note="점은 오늘 비용이 늘어난 곳입니다."
          >
            <RuleChart
              rules={rules}
              axisNames={{ rate: '증가율', share: '전체 증가액 중 비중' }}
              spots={spots.map((spot) => ({
                ...spot,
                grade: gradeOf(spot),
              }))}
            />
          </Figure>
          <table className="rows counts">
            <caption className="sr-only">최근 28일에 알렸을 건수</caption>
            <thead>
              <tr>
                <th scope="col">최근 28일에 알렸을 건수</th>
                <th scope="col" className="n">
                  지금 기준
                </th>
                <th scope="col" className="n">
                  새 기준
                </th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['경고', 'warning'],
                  ['주의', 'caution'],
                ] as const
              ).map(([name, key]) => (
                <tr key={key}>
                  <td>{name}</td>
                  <td className="n">{counts.current[key]}건</td>
                  <td className="n">
                    <b>{counts.next[key]}건</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="settings-layout">
        <section>
          <h2>바꾼 기록</h2>
          {changes.length === 0 ? (
            <p className="empty">아직 바꾼 적이 없습니다.</p>
          ) : (
            <dl className="ruled">
              {changes.map((change, n) => (
                <div key={n}>
                  <dt>
                    {monthDay(change.date)} {change.who}
                  </dt>
                  <dd>
                    {changedKeys(change.before, change.after)
                      .map(
                        (key) =>
                          `${SETTING_NAME[key]} ${settingText(key, change.before)}에서 ${settingText(key, change.after)}`,
                      )
                      .join(', ')}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </section>
        {personal}
      </div>
      {resetting && (
        <ConfirmDialog
          title="기본값으로 되돌립니까?"
          actionLabel="되돌립니다"
          onClose={() => setResetting(false)}
          onConfirm={() => {
            setResetting(false)
            save(DEFAULTS)
          }}
        >
          <p>공용 설정을 모두 기본값으로 저장합니다. 바꾼 기록에 남습니다.</p>
        </ConfirmDialog>
      )}
      <Decide
        text={
          wrong
            ? '넣을 수 없는 값이 있습니다.'
            : changed.length > 0
              ? `${changed.length}개를 바꿨습니다.`
              : '바꾼 값이 없습니다.'
        }
      >
        <Button
          disabled={changedKeys(saved, DEFAULTS).length === 0 && changed.length === 0}
          onClick={() => setResetting(true)}
        >
          기본값으로 되돌리기
        </Button>
        <Button primary disabled={wrong || changed.length === 0} onClick={() => save(now)}>
          저장하기
        </Button>
      </Decide>
    </>
  )
}
