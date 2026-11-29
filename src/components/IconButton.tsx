import type { ReactNode } from 'react'

interface IconButtonProps {
  icon: ReactNode
  onClick?: () => void
  className?: string
  ariaLabel?: string
}

const IconButton = ({ icon, onClick, className = 'nav-icon-btn', ariaLabel }: IconButtonProps) => {
  return (
    <button
      onClick={onClick}
      className={className}
      aria-label={ariaLabel}
    >
      {icon}
    </button>
  )
}

export default IconButton