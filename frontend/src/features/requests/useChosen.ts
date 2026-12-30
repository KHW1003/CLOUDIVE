import { useSearchParams } from 'react-router'

/** 목록에서 고른 요청서. 주소에 ?id=31 로 남아 뒤로 가기로 목록에 돌아온다 */
export function useChosen() {
  const [search, setSearch] = useSearchParams()
  const id = Number(search.get('id'))
  return {
    id: Number.isInteger(id) && id > 0 ? id : null,
    choose: (next: number) => setSearch({ id: String(next) }),
    clear: () => setSearch({}),
  }
}
