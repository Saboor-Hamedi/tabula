import { EmptyPlaceholder } from '../common/EmptyPlaceholder'
import { CodeIcon } from '../common/Icons'

/**
 * Results panel tab.
 *
 * Kept intentionally empty per workspace configuration: all code blocks,
 * figures, and tables render inline directly under their code wrappers in chat.
 */
export function PythonPanel() {
  return (
    <EmptyPlaceholder
      icon={<CodeIcon size={17} />}
      title="No results yet"
      description="Charts and tables appear directly inside your chat responses."
    />
  )
}
