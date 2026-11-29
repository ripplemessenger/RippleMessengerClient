import ListBulletin from './ListBulletin'
import EmptyState from '../EmptyState'
import PageList from '../PageList'

/**
 * Shared bulletin list renderer extracted from PortalPage, BulletinFollowPage,
 * BulletinAddressPage.
 * Renders the inner shell (tab-page > page-inner) shared by all these pages.
 * Pages that need modals (Publish/Forward/Paste) should wrap this component in
 * `page-wrapper` and render modals before <BulletinListPage />.
 * Pages without modals can use this component directly — it renders its own wrapper.
 */
export interface BulletinListProps {
  title: React.ReactNode
  bulletins: import('../../store/rootState').BulletinRow[]
  bulletinData?: { page: number; totalPage: number } | null
  pageListType?: string
  pageListPayload?: Record<string, unknown>
  showEmpty?: boolean
  emptyIcon?: React.ReactNode
  emptyTitle?: string
  emptyDescription?: string
  wrapperStyle?: 'card' | 'list'
  extraContent?: React.ReactNode
  renderWrapper?: boolean
}

export default function BulletinListPage({
  title,
  bulletins,
  bulletinData,
  pageListType,
  pageListPayload = {},
  showEmpty = true,
  emptyIcon,
  emptyTitle,
  emptyDescription,
  wrapperStyle = 'list',
  extraContent,
  renderWrapper = true
}: BulletinListProps) {
  const hasBulletins = bulletins.length > 0
  const shouldShowPagination = bulletinData && pageListType && bulletinData.totalPage > 1

  const pageListElement = shouldShowPagination ? (
    <PageList
      current_page={bulletinData.page}
      total_page={bulletinData.totalPage}
      dispatch_type={pageListType}
      payload={pageListPayload}
    />
  ) : null

  const listContent = (
    <div className="bulletin-list-content">
      {!hasBulletins && showEmpty ? (
        <EmptyState icon={emptyIcon} title={emptyTitle ?? ''} description={emptyDescription} />
      ) : (
        bulletins.map((bulletin) => <ListBulletin key={bulletin.hash} bulletin={bulletin} />)
      )}
    </div>
  )

  const innerContent =
    wrapperStyle === 'card' ? (
      <div className="max-w-full min-w-0 p-4 rounded-xl card">
        {pageListElement}
        {listContent}
        {pageListElement}
      </div>
    ) : (
      <div className="bulletin-card-list">
        {pageListElement}
        {listContent}
        {pageListElement}
      </div>
    )

  const innerShell = (
    <div className="tab-page">
      <div className="page-inner">
        <div className="card-title flex flex-row items-center">{title}</div>
        {extraContent}
        {innerContent}
      </div>
    </div>
  )

  if (renderWrapper) {
    return <div className="page-wrapper">{innerShell}</div>
  }

  return innerShell
}
