import React from 'react'
import { createSearchParams, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import AvatarName from '../AvatarName'
import { AiOutlineLink } from 'react-icons/ai'

const BulletinLink = ({ address, sequence, hash, sour_address }: { address: string; sequence: number; hash: string; sour_address?: string }) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const goto_bulletin = () => {
        const params: Record<string, string> = {
      hash: hash,
      address: address,
      sequence: String(sequence)
    }
    if (sour_address !== undefined) params.sour_address = sour_address
    navigate({
      pathname: '/bulletin_view',
      search: `?${createSearchParams(params)}`
    })
  }

  return (
    <button
      className="flex flex-row items-center gap-1 cursor-pointer text-text-secondary dark:text-dark-text-secondary rounded-md border border-primary/30 dark:border-primary/40 px-2 py-0.5 min-w-0 overflow-hidden break-all hover:bg-primary/10 dark:hover:bg-primary/20 hover:border-primary/60 dark:hover:border-primary/50 hover:text-text-primary dark:hover:text-dark-text-primary transition-colors focus:outline-none"
      title={hash}
      onClick={() => {
        goto_bulletin()
      }}
      aria-label={t('bulletin.view_bulletin', { seq: sequence })}
      key={hash}
    >
      <AiOutlineLink className="icon-sm" />
      <AvatarName address={address} short_flag={true} />#{sequence}
    </button>
  )
}

export default React.memo(BulletinLink)
