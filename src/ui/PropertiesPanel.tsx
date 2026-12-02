/**
 * Properties panel: edit the selected element, or delete it.
 *
 * Controls are grouped in sections, and only the ones that apply to the selected element's type are
 * shown (a rectangle has no text or typography; a circle has no corner radius):
 *
 *   Element      name (and the type, shown for information)
 *   Content      text, or a button's label                       text, button
 *   Transform    X, Y, width, height, rotation, opacity, scale   all
 *   Appearance   background colour, corner radius                all (a circle has no radius)
 *   Typography   text colour, font size, font weight             text, button
 *
 * Two-way sync needs no extra code: the inputs READ the element from the project store, and a
 * valid edit goes through the `updateElement` command, which writes to the same store the canvas,
 * the layers list and the selection overlay use. Dragging a handle changes the store, which changes
 * these numbers; typing a name changes the store, which changes the layer row.
 *
 * The panel scrolls inside itself when it is taller than the space it has, so the window never scrolls.
 */
import { Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { deleteElement } from '../state/editorCommands'
import { ColorPropertyInput } from './ColorPropertyInput'
import { ELEMENT_META } from './elementMeta'
import { PropertyInput } from './PropertyInput'
import {
  BACKGROUND_FIELD,
  BORDER_RADIUS_FIELD,
  contentField,
  FONT_SIZE_FIELD,
  FONT_WEIGHT_OPTIONS,
  NAME_FIELD,
  PROPERTY_FIELDS,
  readNumberField,
  TEXT_COLOR_FIELD,
  visibleGroups,
} from './propertyFields'
import { reportFailure } from './reportFailure'
import { SelectPropertyInput } from './SelectPropertyInput'
import { TextPropertyInput } from './TextPropertyInput'
import { useSelectedElement } from './useSelectedElement'

function Section({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <fieldset aria-label={title} data-testid={testId} className="m-0 min-w-0 border-x-0 border-b-0 border-t border-solid border-line p-0 pt-3 first:border-t-0 first:pt-0">
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">{title}</h3>
      <div className="grid grid-cols-2 gap-x-2 gap-y-3">{children}</div>
    </fieldset>
  )
}

/** A control that spans both columns of a section. */
const wide = 'col-span-2'

export function PropertiesPanel() {
  const selected = useSelectedElement()

  return (
    <section aria-label="Properties" className="flex min-h-0 max-h-[68%] shrink-0 flex-col" data-testid="properties-panel">
      <div className="flex h-9 shrink-0 items-center px-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted">Properties</h2>
      </div>

      {selected ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3" data-testid="properties-summary">
          {/* `key` makes React create fresh inputs (and so discard any draft) when the selection changes. */}
          <div key={selected.id} className="flex flex-col gap-3">
            <Section title="Element" testId="section-element">
              <div className={wide}>
                <TextPropertyInput elementId={selected.id} field={NAME_FIELD} storedValue={selected.name} />
              </div>
              <p className={`${wide} text-[11px] text-muted`}>Type: {ELEMENT_META[selected.type].label}</p>
            </Section>

            {visibleGroups(selected.type).content && selected.text !== undefined ? (
              <Section title="Content" testId="section-content">
                <div className={wide}>
                  <TextPropertyInput elementId={selected.id} field={contentField(selected.type)} storedValue={selected.text} />
                </div>
              </Section>
            ) : null}

            <Section title="Transform" testId="section-transform">
              {PROPERTY_FIELDS.map((field) => (
                <PropertyInput key={field.key} elementId={selected.id} field={field} storedValue={readNumberField(selected, field)} />
              ))}
            </Section>

            <Section title="Appearance" testId="section-appearance">
              <div className={wide}>
                <ColorPropertyInput elementId={selected.id} field={BACKGROUND_FIELD} storedValue={selected.style.backgroundColor} />
              </div>
              {visibleGroups(selected.type).cornerRadius ? (
                <PropertyInput
                  elementId={selected.id}
                  field={BORDER_RADIUS_FIELD}
                  storedValue={readNumberField(selected, BORDER_RADIUS_FIELD)}
                />
              ) : null}
            </Section>

            {visibleGroups(selected.type).typography ? (
              <Section title="Typography" testId="section-typography">
                <div className={wide}>
                  <ColorPropertyInput elementId={selected.id} field={TEXT_COLOR_FIELD} storedValue={selected.style.color} />
                </div>
                <PropertyInput elementId={selected.id} field={FONT_SIZE_FIELD} storedValue={readNumberField(selected, FONT_SIZE_FIELD)} />
                <SelectPropertyInput
                  elementId={selected.id}
                  label="Font weight"
                  testId="prop-fontWeight"
                  storedValue={selected.style.fontWeight}
                  options={FONT_WEIGHT_OPTIONS}
                />
              </Section>
            ) : null}
          </div>

          <button
            type="button"
            data-testid="delete-element"
            onClick={() => reportFailure(deleteElement(selected.id))}
            className="mt-4 flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-line text-[12px] font-medium text-muted transition-colors hover:border-danger hover:bg-danger/10 hover:text-danger"
          >
            <Trash2 size={14} aria-hidden="true" />
            Delete element
          </button>
        </div>
      ) : (
        <p className="px-3 pb-4 text-[12px] leading-relaxed text-muted" data-testid="properties-summary">
          Select an element to see its properties.
        </p>
      )}
    </section>
  )
}
