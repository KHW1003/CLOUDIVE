import { createBrowserRouter, type RouteObject } from 'react-router'
import { Empty } from '@/components/PageState'
import { LlmCallsPage } from '@/features/ai/LlmCallsPage'
import { LoginPage } from '@/features/auth/LoginPage'
import { CaseDetailPage } from '@/features/cases/CaseDetailPage'
import { CaseListPage } from '@/features/cases/CaseListPage'
import { CostsPage } from '@/features/costs/CostsPage'
import { DataPage } from '@/features/data/DataPage'
import { HomePage } from '@/features/home/HomePage'
import { NoticesPage } from '@/features/notices/NoticesPage'
import { ReportPage } from '@/features/reports/ReportPage'
import { ApprovalsPage } from '@/features/requests/ApprovalsPage'
import { InboxPage } from '@/features/requests/InboxPage'
import { RequestListPage } from '@/features/requests/RequestListPage'
import { RequestPage } from '@/features/requests/RequestPage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { TagsPage } from '@/features/tags/TagsPage'
import { Shell } from './Shell'

const pages: RouteObject[] = [
  { index: true, element: <HomePage /> },
  { path: 'notifications', element: <NoticesPage /> },
  { path: 'cases', element: <CaseListPage /> },
  { path: 'cases/:caseId', element: <CaseDetailPage /> },
  { path: 'requests', element: <RequestListPage /> },
  { path: 'requests/:requestId', element: <RequestPage /> },
  { path: 'approvals', element: <ApprovalsPage /> },
  { path: 'inbox', element: <InboxPage /> },
  { path: 'costs', element: <CostsPage /> },
  { path: 'tags', element: <TagsPage /> },
  { path: 'data', element: <DataPage /> },
  { path: 'llm-calls', element: <LlmCallsPage /> },
  { path: 'reports', element: <ReportPage /> },
  { path: 'settings', element: <SettingsPage /> },
  { path: '*', element: <Empty reason="삭제되었거나 없는 항목입니다." /> },
]

// 공통 부품을 모아 보는 화면. 배포한 서비스에는 들어가지 않는다
if (import.meta.env.DEV) {
  pages.unshift({
    path: 'dev/parts',
    lazy: async () => ({ Component: (await import('./PartsPage')).PartsPage }),
  })
}

const routes: RouteObject[] = [
  { path: '/login', element: <LoginPage /> },
  { path: '/', element: <Shell />, children: pages },
]

// 서버와 로그인 없이 시안을 넘겨 보는 화면. 이것도 배포한 서비스에는 들어가지 않는다
if (import.meta.env.DEV) {
  routes.unshift({
    path: '/demo',
    lazy: async () => ({ Component: (await import('@/demo/DemoPage')).DemoPage }),
  })
}

export const router = createBrowserRouter(routes)
