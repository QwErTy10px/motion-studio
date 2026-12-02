/**
 * A small animated project for tests, built through the REAL domain operations (so it is valid by
 * construction), with fixed ids so tests can name tracks and keyframes exactly.
 *
 *   elements   a (a rectangle at x 380), b (a text)
 *   animation  duration 5000 ms, two tracks:
 *     t-a-x       element a, x:        k1 at 0 ms = 100 (easeOut), k2 at 1000 ms = 300 (linear), k3 at 2000 ms = 200 (linear)
 *     t-b-opacity element b, opacity:  k4 at 500 ms = 1 (linear)
 *
 * Test helper only: never imported by app code.
 */
import { addKeyframe } from '../domain/animationOperations'
import { createElement } from '../domain/elementFactory'
import { addElementToProject, createEmptyProject } from '../domain/projectOperations'
import type { MotionProject } from '../domain/types'
import { unwrap } from './unwrap'

export function animatedProject(): MotionProject {
  let project = createEmptyProject({ id: 'animated', name: 'Animated' })
  project = unwrap(addElementToProject(project, createElement(project, 'rectangle', 'a')))
  project = unwrap(addElementToProject(project, createElement(project, 'text', 'b')))
  const key = (trackId: string, keyframeId: string, elementId: string, property: string, time: number, value: number, easing: string) => {
    project = unwrap(addKeyframe(project, { elementId, property, time, value, easing, trackId, keyframeId }))
  }
  key('t-a-x', 'k1', 'a', 'x', 0, 100, 'easeOut')
  key('t-a-x', 'k2', 'a', 'x', 1000, 300, 'linear')
  key('t-a-x', 'k3', 'a', 'x', 2000, 200, 'linear')
  key('t-b-opacity', 'k4', 'b', 'opacity', 500, 1, 'linear')
  return project
}
