import type { ReactNode } from 'react'

/**
 * Reusable empty-state display with icon, heading, and optional description.
 */
interface EmptyStateProps {
  icon?: ReactNode
  title: string
  description?: string
  className?: string
}

export default function EmptyState({ icon, title, description, className = '' }: EmptyStateProps) {
  return (
    <div className={`empty-state-box mx-auto max-w-sm py-12 ${className}`}>
      {icon}
      <h3 className='text-lg font-medium text-text-secondary dark:text-dark-text-secondary'>{title}</h3>
      {description && (
        <p className="text-sm text-text-secondary/60 dark:text-dark-text-secondary/60 mt-2">{description}</p>
      )}
    </div>
  )
}
