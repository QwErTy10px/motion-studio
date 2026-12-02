import { describe, expect, it } from 'vitest'
import { createElement } from '../domain/elementFactory'
import { createEmptyProject } from '../domain/projectOperations'
import { elementCss } from './elementCss'

const project = createEmptyProject({ id: 'p' })
const make = (type: Parameters<typeof createElement>[1]) => createElement(project, type, `id-${type}`)

describe('elementCss', () => {
  it('positions with translate, then rotate, then scale, around the centre, from left:0 / top:0', () => {
    const element = { ...make('rectangle'), x: 40, y: 25, rotation: 30 }
    const css = elementCss(element)
    expect(css.left).toBe(0)
    expect(css.top).toBe(0)
    expect(css.transform).toBe('translate(40px, 25px) rotate(30deg) scale(1)')
    expect(css.transformOrigin).toBe('50% 50%')
  })

  it('handles negative and fractional positions and rotation', () => {
    const css = elementCss({ ...make('rectangle'), x: -12.5, y: 0.25, rotation: -45 })
    expect(css.transform).toBe('translate(-12.5px, 0.25px) rotate(-45deg) scale(1)')
  })

  it('applies the element scale last, so it grows or shrinks the element about its centre', () => {
    expect(elementCss({ ...make('rectangle'), x: 10, y: 20, rotation: 90, scale: 1.5 }).transform).toBe('translate(10px, 20px) rotate(90deg) scale(1.5)')
    expect(elementCss({ ...make('rectangle'), scale: 0.01 }).transform).toContain('scale(0.01)')
  })

  it('copies size, opacity and style from the element', () => {
    const element = make('rectangle')
    const css = elementCss({ ...element, width: 321, height: 123, opacity: 0.4 })
    expect(css.width).toBe(321)
    expect(css.height).toBe(123)
    expect(css.opacity).toBe(0.4)
    expect(css.backgroundColor).toBe(element.style.backgroundColor)
    expect(css.borderRadius).toBe(element.style.borderRadius)
  })

  it('always draws a circle fully round, even if borderRadius is stored as 0', () => {
    const circle = make('circle')
    expect(circle.style.borderRadius).toBe(0)
    expect(elementCss(circle).borderRadius).toBe('50%')
  })

  it('centres button labels horizontally but left-aligns text labels', () => {
    expect(elementCss(make('button')).justifyContent).toBe('center')
    expect(elementCss(make('text')).justifyContent).toBe('flex-start')
  })

  it('does not change the element it is given', () => {
    const element = make('text')
    const copy = structuredClone(element)
    elementCss(element)
    expect(element).toEqual(copy)
  })
})
