/**
 * Shared Markdown list component customizations for react-markdown.
 * Provides custom ul/ol/li renderers with dynamic padding based on nesting depth.
 */
const markdownListComponents = {
  ul({ depth, ordered, className, children, ...props }: { depth?: number; ordered?: boolean; className?: string; children?: React.ReactNode }) {
    return (
      <ul
        className={`list-disc pl-6 ${className}`}
        style={{ paddingLeft: (depth as number) * 20 + 'px' }}
        {...props}
      >
        {children}
      </ul>
    );
  },
  ol({ depth, ordered, className, children, ...props }: { depth?: number; ordered?: boolean; className?: string; children?: React.ReactNode }) {
    return (
      <ol
        className={`list-decimal pl-6 ${className}`}
        style={{ paddingLeft: (depth as number) * 20 + 'px' }}
        {...props}
      >
        {children}
      </ol>
    );
  },
  li({ className, children, ...props }: { className?: string; children?: React.ReactNode }) {
    return (
      <li className={`mb-2 ${className}`} {...props}>
        {children}
      </li>
    );
  }
};

export default markdownListComponents;
