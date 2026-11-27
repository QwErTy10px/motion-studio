/**
 * Element toolbox: one button per element type.
 *
 * The button only calls the `addElement` COMMAND. The command builds the element
 * (domain), stores it (project store) and selects it (editor store), so this component
 * contains no state logic at all.
 */
import { addElement } from '../state/editorCommands'
import { ELEMENT_META, TOOLBOX_ORDER } from './elementMeta'
import { reportFailure } from './reportFailure'

export function Toolbox() {
  return (
    <nav
      aria-label="Add element"
      className="flex w-[72px] shrink-0 flex-col items-center gap-1 border-r border-line bg-panel py-3"
    >
      {TOOLBOX_ORDER.map((type) => {
        const { icon: Icon, label } = ELEMENT_META[type]
        return (
          <button
            key={type}
            type="button"
            title={`Add ${label.toLowerCase()}`}
            aria-label={`Add ${label.toLowerCase()}`}
            data-testid={`toolbox-${type}`}
            onClick={() => reportFailure(addElement(type))}
            className="group flex w-14 flex-col items-center gap-1 rounded-lg py-2 text-muted transition-colors hover:bg-hover hover:text-ink active:bg-raised"
          >
            <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
            <span className="text-[10px] font-medium">{label}</span>
          </button>
        )
      })}
    </nav>
  )
}
