import React, { type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import AvatarName from '../AvatarName'
import TextTimestamp from '../TextTimestamp'
import SessionName from './SessionName'
import { SessionType } from '../../lib/AppConst'
import AvatarWithBadger from './AvatarWithBadger'

const ListSession = ({ session, onSessionClick, textSize = 'text-base' }: { session: import('../../store/rootState').SessionEntry; onSessionClick?: (session: import('../../store/rootState').SessionEntry) => void; textSize?: string }) => {
  const { t } = useTranslation()
  const rowClass = `flex flex-row mx-1.5 mt-2 cursor-pointer rounded-lg px-2 py-1 hover:bg-primary/5 dark:hover:bg-primary/10 transition-colors`
  const handleClick = () => onSessionClick?.(session)

  return (
    <div className={`${textSize}`}>
      {session.type === SessionType.Private && (
        <div
          className={rowClass}
          onClick={handleClick}
          onKeyDown={(e: KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') handleClick()
          }}
          role="button"
          tabIndex={0}
          aria-label={t('chat.open_chat', { address: session.address })}
        >
          <AvatarWithBadger
            session_type={session.type}
            address={session.address}
            new_msg_count={session.new_msg_count}
          />
          <div className="flex flex-col justify-between px-1">
            <AvatarName address={session.address ?? ''} />
            <TextTimestamp timestamp={session.updated_at} textSize={'text-xs'} />
          </div>
        </div>
      )}
      {session.type === SessionType.Group && (
        <div
          className={rowClass}
          onClick={handleClick}
          onKeyDown={(e: KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') handleClick()
          }}
          role="button"
          tabIndex={0}
          aria-label={t('chat.open_group', { name: session.name })}
        >
          <AvatarWithBadger session_type={session.type} member={session.member} new_msg_count={session.new_msg_count} />
          <div className="flex flex-col justify-between px-1">
            <SessionName name={session.name ?? ''} />
            <TextTimestamp timestamp={session.updated_at} textSize={'text-xs'} />
          </div>
        </div>
      )}
    </div>
  )
}

export default React.memo(ListSession)
