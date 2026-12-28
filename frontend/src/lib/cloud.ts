/** 리전 코드로 어느 회사의 클라우드인지 알아낸다. 비용 데이터에 회사 컬럼이 따로 없어서,
    회사마다 다른 코드 모양을 본다: us-east-1 은 Amazon, us-east1 은 Google, eastus 는 Microsoft */
const CLOUDS: [shape: RegExp, name: string][] = [
  [/^[a-z]{2}(-[a-z]+)+-\d+$/, 'Amazon Web Services'],
  [/^[a-z]+-[a-z]+\d+$/, 'Google Cloud'],
  [/^[a-z]+\d?$/, 'Microsoft Azure'],
]
/** 자주 쓰는 곳만 우리말로 적고, 나머지는 코드를 그대로 보여 준다 */
const CITY: Record<string, string> = {
  'ap-northeast-1': '도쿄',
  'ap-northeast-2': '서울',
  'ap-southeast-1': '싱가포르',
  'us-east-1': '버지니아 북부',
  'us-west-2': '오리건',
  'asia-northeast1': '도쿄',
  'asia-northeast3': '서울',
  'asia-southeast1': '싱가포르',
  'us-central1': '아이오와',
  koreacentral: '한국 중부',
  koreasouth: '한국 남부',
  japaneast: '일본 동부',
  eastus: '미국 동부',
}

export const cloudOf = (region: string) =>
  CLOUDS.find(([shape]) => shape.test(region))?.[1] ?? null

/** 서버가 있는 곳. 모르는 코드는 코드만 적고, 리전 값이 없으면 null */
export function whereIs(regions: string[] = []) {
  const names = regions.map((region) =>
    [cloudOf(region), CITY[region] ?? region].filter(Boolean).join(' '),
  )
  if (names.length === 0) return null
  return names.length === 1 ? names[0]! : `${names[0]} 외 ${names.length - 1}곳`
}
