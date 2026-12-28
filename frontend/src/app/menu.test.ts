import { describe, expect, it } from 'vitest'
import { menuAt, menuFor } from './menu'

const labels = (role: Parameters<typeof menuFor>[0]) => menuFor(role).map((item) => item.label)

describe('역할마다 보이는 메뉴 (기능 명세서 3장)', () => {
  it('작성자', () => {
    expect(labels('writer')).toEqual(['홈', '건 목록', '요청서', '비용 조회', '태그 현황', '월간 보고서', '설정'])
  })
  it('승인자', () => {
    expect(labels('approver')).toEqual(['홈', '승인함', '건 목록', '요청서', '비용 조회', '월간 보고서', '설정'])
  })
  it('받는 팀', () => {
    expect(labels('receiver')).toEqual(['홈', '받은 요청서', '비용 조회', '월간 보고서', '설정'])
  })
  it('관리자', () => {
    expect(labels('admin')).toEqual([
      '홈', '건 목록', '요청서', '비용 조회', '태그 현황', '월간 보고서', '데이터 관리', 'AI 호출 기록', '설정',
    ])
  })
  it('상세 화면은 목록의 메뉴를 따른다', () => {
    expect(menuAt('/cases/12')?.label).toBe('건 목록')
    expect(menuAt('/')?.label).toBe('홈')
    expect(menuAt('/notifications')).toBeUndefined()
  })
})
