declare module 'react-dom/client' {
  import React from 'react'
  export function createRoot(
    container: Element | Document | DocumentFragment,
    options?: { identifierPrefix?: string } | null
  ): { render(children: React.ReactNode): void; unmount(): void }
  const _default: { createRoot: typeof createRoot }
  export default _default
}
