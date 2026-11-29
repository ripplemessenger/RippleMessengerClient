import { useState, useEffect, useCallback, useRef } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { useNavigate, createSearchParams } from 'react-router-dom'
import { MdOutlineArticle } from 'react-icons/md'
import { BiSolidFileJson } from 'react-icons/bi'
import { useTranslation } from 'react-i18next'
import TextTimestamp from '../../components/TextTimestamp'
import EmptyState from '../../components/EmptyState'
import BulletinPaste from '../../components/Bulletin/BulletinPaste'
import {
  selectBulletinManagementData,
  selectAllTagsList,
  selectUserAddress,
  selectAllBulletinAddressesList,
  selectPublishFlags
} from '../../selectors'
import { setBulletinAddress, setPasteFlag } from '../../store/slices/MessengerSlice'
import type { BulletinManagementRow } from '../../store/rootState'
import {
  LoadBulletinManagementList,
  DeleteBulletinItem,
  BulkDeleteBulletins,
  SearchBulletinManagementList,
  LoadBulletinManagementByTag,
  LoadAllTags,
  LoadAllBulletinAddresses
} from '../../store/sagas/messenger.actions'

const filterOptions = [
  { value: 'all', key: 'setting.filter_all' },
  { value: 'mine', key: 'setting.filter_mine' },
  { value: 'bookmarked', key: 'setting.filter_bookmarked' },
  { value: 'followed', key: 'setting.filter_followed' }
]

export default function BulletinManagerPanel() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const { list, page, totalPage } = useSelector(selectBulletinManagementData)
  const allTags = useSelector(selectAllTagsList)
  const allAddresses = useSelector(selectAllBulletinAddressesList)
  const userAddress = useSelector(selectUserAddress)
  const { showPaste: ShowPasteFlag } = useSelector(selectPublishFlags)
  const [currentFilter, setCurrentFilter] = useState('all')
  
  const [selectedHashes, setSelectedHashes] = useState<string[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedTag, setSelectedTag] = useState('')
  const [selectedAddress, setSelectedAddress] = useState('')
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Filters where every visible item is protected from deletion
  const protectedFilters = new Set(['mine', 'bookmarked', 'followed'])

  const isProtected = useCallback(
    (item: BulletinManagementRow) => {
      if (protectedFilters.has(currentFilter)) return true
      if (!userAddress) return false
      return item.address === userAddress || item.is_marked === true || item.is_followed === true
    },
    [currentFilter, userAddress]
  )

  useEffect(() => {
    dispatch(LoadAllTags())
    dispatch(LoadAllBulletinAddresses())
  }, [dispatch])

  const handleSearch = useCallback(
    (q: string) => {
      clearTimeout(searchTimer.current ?? undefined)
      searchTimer.current = setTimeout(() => {
        dispatch(SearchBulletinManagementList({ query: q, filter: currentFilter, addressFilter: selectedAddress }))
      }, 300)
    },
    [dispatch, currentFilter, selectedAddress]
  )

  useEffect(() => {
    setSearchQuery('')
    setSelectedTag('')
    setSelectedAddress('')
    dispatch(LoadBulletinManagementList({ filter: currentFilter, page: 1 }))
    setSelectedHashes([])
  }, [currentFilter])

  // If the selected address no longer exists (its bulletins were all deleted), reset the filter
  useEffect(() => {
    if (selectedAddress && !allAddresses.some((a) => a.address === selectedAddress)) {
      setSelectedAddress('')
      dispatch(LoadBulletinManagementList({ filter: currentFilter, page: 1 }))
    }
  }, [allAddresses, selectedAddress, currentFilter, dispatch])

  useEffect(() => {
    return () => clearTimeout(searchTimer.current ?? undefined)
  }, [])

  const handlePageChange = useCallback(
    (newPage: number) => {
      if (newPage < 1 || newPage > totalPage) return
      dispatch(LoadBulletinManagementList({ filter: currentFilter, page: newPage, addressFilter: selectedAddress }))
      setSelectedHashes([])
    },
    [dispatch, currentFilter, selectedAddress, totalPage]
  )

  const toggleSelect = useCallback(
    (hash: string) => {
      const item = list.find((i) => i.hash === hash)
      if (item && isProtected(item)) return
      setSelectedHashes((prev) => (prev.includes(hash) ? prev.filter((h) => h !== hash) : [...prev, hash]))
    },
    [list, isProtected]
  )

  const toggleSelectAll = useCallback(() => {
    const nonProtected = list.filter((item) => !isProtected(item))
    if (nonProtected.length === 0) return
    const unprotectedHashes = nonProtected.map((item) => item.hash)
    const allSelected = unprotectedHashes.every((h) => selectedHashes.includes(h))
    setSelectedHashes((prev) => (allSelected ? prev.filter((h) => !unprotectedHashes.includes(h)) : unprotectedHashes))
  }, [list, isProtected, selectedHashes])

  const handleDeleteSingle = useCallback(
    (hash: string) => {
      dispatch(DeleteBulletinItem({ hash, filter: currentFilter, addressFilter: selectedAddress }))
    },
    [dispatch, currentFilter, selectedAddress]
  )

  const handleBulkDelete = useCallback(() => {
    if (selectedHashes.length === 0) return
    dispatch(BulkDeleteBulletins({ hashes: selectedHashes, filter: currentFilter, addressFilter: selectedAddress }))
    setSelectedHashes([])
  }, [dispatch, selectedHashes, currentFilter, selectedAddress])

  const gotoAddress = useCallback(
    (address: string) => {
      dispatch(setBulletinAddress(address))
      navigate('/bulletin_address')
    },
    [dispatch, navigate]
  )

  const gotoBulletin = useCallback(
    (item: BulletinManagementRow) => {
      navigate({
        pathname: '/bulletin_view',
        search: `?${createSearchParams({ hash: item.hash, address: item.address, sequence: String(item.sequence) })}`
      })
    },
    [navigate]
  )

  const handleTagChange = useCallback(
    (tagName: string) => {
      setSelectedTag(tagName)
      setSearchQuery('')
      setSelectedAddress('')
      if (tagName) {
        dispatch(LoadBulletinManagementByTag({ tagName, page: 1 }))
      } else {
        dispatch(LoadBulletinManagementList({ filter: currentFilter, page: 1 }))
      }
      setSelectedHashes([])
    },
    [dispatch, currentFilter]
  )

  const handleAddressChange = useCallback(
    (addressVal: string) => {
      setSelectedAddress(addressVal)
      setSearchQuery('')
      setSelectedTag('')
      dispatch(LoadBulletinManagementList({ filter: currentFilter, page: 1, addressFilter: addressVal }))
      setSelectedHashes([])
    },
    [dispatch, currentFilter]
  )

  return (
    <>
      <div className="flex flex-row items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          {/* Filter dropdown */}
          <select
            value={currentFilter}
            onChange={(e) => setCurrentFilter(e.target.value)}
            className="px-3 py-1.5 text-sm border rounded-lg bg-white dark:bg-gray-900 border-primary/20 dark:border-primary/30 text-text-primary dark:text-dark-text-primary focus:outline-none focus:ring-1 focus:ring-primary/40"
          >
            {filterOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {t(opt.key)}
              </option>
            ))}
          </select>

          {/* Address filter dropdown */}
          {allAddresses.length > 0 && (
            <select
              value={selectedAddress}
              onChange={(e) => handleAddressChange(e.target.value)}
              className="px-3 py-1.5 text-sm border rounded-lg bg-white dark:bg-gray-900 border-primary/20 dark:border-primary/30 text-text-primary dark:text-dark-text-primary focus:outline-none focus:ring-1 focus:ring-primary/40"
            >
              <option value="">{t('setting.all_addresses')}</option>
              {allAddresses.map((addr) => (
                <option key={addr.address} value={addr.address}>
                  {addr.nickname ||
                    addr.address.substring(0, 6) + '...' + addr.address.substring(addr.address.length - 4)}{' '}
                  ({addr.cnt})
                </option>
              ))}
            </select>
          )}

          {/* Tag filter dropdown */}
          {allTags.length > 0 && (
            <select
              value={selectedTag}
              onChange={(e) => handleTagChange(e.target.value)}
              className="px-3 py-1.5 text-sm border rounded-lg bg-white dark:bg-gray-900 border-primary/20 dark:border-primary/30 text-text-primary dark:text-dark-text-primary focus:outline-none focus:ring-1 focus:ring-primary/40"
            >
              <option value="">{t('setting.all_tags')}</option>
              {allTags.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          )}

          {/* Search input */}
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value)
                handleSearch(e.target.value)
              }}
              placeholder={t('ui.search_content')}
              className="pl-8 pr-3 py-1.5 text-sm border rounded-lg bg-white dark:bg-gray-900 border-primary/20 dark:border-primary/30 text-text-primary dark:text-dark-text-primary focus:outline-none focus:ring-1 focus:ring-primary/40"
            />
            <svg
              className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-text-secondary/50 dark:text-dark-text-secondary/50"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </div>

          {/* Paste JSON */}
          <button
            onClick={() => dispatch(setPasteFlag(true))}
            className="btn-sm btn-secondary flex items-center gap-1.5"
            title={t('common.paste_bulletin')}
          >
            <BiSolidFileJson className="w-4 h-4" />
            {t('common.paste_bulletin')}
          </button>

          {/* Bulk delete */}
          {selectedHashes.length > 0 && (
            <button onClick={() => handleBulkDelete()} className="btn-sm btn-danger">
              {t('setting.delete_selected', { count: selectedHashes.length })}
            </button>
          )}
        </div>
      </div>

      {list.length > 0 ? (
        <>
          <div className={`table-container`}>
            <table className="table-fixed w-full divide-y divide-primary/10 dark:divide-primary/20">
              <thead>
                <tr className="table-header-row">
                  <th style={{ width: 48 }}>
                    <input
                      type="checkbox"
                      checked={
                        selectedHashes.length === list.filter((item) => !isProtected(item)).length &&
                        list.filter((item) => !isProtected(item)).length > 0
                      }
                      onChange={toggleSelectAll}
                      disabled={
                        protectedFilters.has(currentFilter) || list.filter((item) => !isProtected(item)).length === 0
                      }
                      title={protectedFilters.has(currentFilter) ? t('setting.cannot_delete_bulletin') : undefined}
                      className="rounded disabled:opacity-40 disabled:cursor-not-allowed"
                    />
                  </th>
                  <th style={{ width: 160 }}>{t('setting.address')}</th>
                  <th style={{ width: 72 }}>{t('setting.seq')}</th>
                  <th>{t('setting.content')}</th>
                  <th style={{ width: 128 }}>{t('setting.timestamp')}</th>
                  <th style={{ width: 108 }}></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-primary/10 dark:divide-primary/20">
                {list.map((item) => {
                  const protected_ = isProtected(item)
                  return (
                    <tr
                      key={item.hash}
                      className={`table-tr ${selectedHashes.includes(item.hash) ? 'bg-primary/5 dark:bg-primary/10' : ''} ${protected_ ? 'opacity-60' : ''}`}
                    >
                      <td className="table-cell">
                        <input
                          type="checkbox"
                          checked={selectedHashes.includes(item.hash)}
                          onChange={() => toggleSelect(item.hash)}
                          disabled={protected_}
                          title={protected_ ? t('setting.protected_bulletin') : undefined}
                          className="rounded disabled:opacity-40 disabled:cursor-not-allowed"
                        />
                      </td>
                      <td className="table-cell text-center">
                        <span
                          className="text-xs font-mono text-primary dark:text-dark-primary cursor-pointer hover:underline"
                          title={item.address}
                          onClick={() => gotoAddress(item.address)}
                        >
                          {item.nickname ||
                            item.address.substring(0, 6) + '...' + item.address.substring(item.address.length - 4)}
                        </span>
                      </td>
                      <td className="table-cell text-center">
                        <span
                          className="text-xs font-mono text-primary dark:text-dark-primary cursor-pointer hover:underline"
                          title={item.hash}
                          onClick={() => gotoBulletin(item)}
                        >
                          {item.sequence}
                        </span>
                      </td>
                      <td className="table-cell max-w-xs">
                        <span
                          className="text-xs text-text-secondary dark:text-dark-text-secondary block truncate"
                          title={item.content_preview}
                        >
                          {item.content_preview}
                        </span>
                      </td>
                      <td className="table-cell">
                        <TextTimestamp timestamp={item.signed_at} />
                      </td>
                      <td className="table-cell">
                        <button
                          className={`btn-sm ${protected_ ? 'btn-secondary opacity-40 cursor-not-allowed' : 'btn-danger'}`}
                          onClick={() => handleDeleteSingle(item.hash)}
                          disabled={protected_}
                          title={protected_ ? t('setting.cannot_delete_bulletin') : undefined}
                        >
                          {protected_ ? t('setting.protected') : t('setting.delete')}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-center gap-4 mt-4 text-sm text-text-secondary dark:text-dark-text-secondary">
            <button
              onClick={() => handlePageChange(page - 1)}
              disabled={page <= 1}
              className="px-3 py-1.5 rounded-lg border border-primary/20 dark:border-primary/30 hover:bg-primary/5 dark:hover:bg-primary/10 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {t('common.prev')}
            </button>
            <span>{t('common.page', { page, total: totalPage })}</span>
            <button
              onClick={() => handlePageChange(page + 1)}
              disabled={page >= totalPage}
              className="px-3 py-1.5 rounded-lg border border-primary/20 dark:border-primary/30 hover:bg-primary/5 dark:hover:bg-primary/10 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {t('common.next')}
            </button>
          </div>
        </>
      ) : (
        <EmptyState
          icon={<MdOutlineArticle className="text-5xl text-primary/30 dark:text-dark-primary/30 mb-3" />}
          title={t('ui.no_bulletins')}
          description={t('ui.bulletins_matching')}
          className="mx-auto max-w-sm mt-8"
        />
      )}

      {ShowPasteFlag && <BulletinPaste />}
    </>
  )
}
