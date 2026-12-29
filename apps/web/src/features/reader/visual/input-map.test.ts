import { describe, expect, it } from 'vitest';
import { mapKey, mapSwipe, mapTap } from './input-map';
import type { InputContext, ReaderAction } from './types';

type KeyEvent = Pick<KeyboardEvent, 'key' | 'target' | 'ctrlKey' | 'metaKey' | 'altKey'>;

const DIRECTIONS = ['ltr', 'rtl'] as const;
const MODES = ['single', 'longStrip'] as const;

function contexts(): InputContext[] {
  return MODES.flatMap((mode) => DIRECTIONS.map((direction) => ({ mode, direction })));
}

function keyEvent(key: string, overrides: Partial<KeyEvent> = {}): KeyEvent {
  return {
    key,
    target: document.body,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...overrides,
  };
}

function fieldEvent(key: string, tag: 'input' | 'textarea' | 'select' | 'editable'): KeyEvent {
  const element = tag === 'editable' ? document.createElement('div') : document.createElement(tag);
  if (tag === 'editable') element.setAttribute('contenteditable', 'true');
  return keyEvent(key, { target: element });
}

describe('mapKey', () => {
  it('maps the single page keys for both directions', () => {
    const expectations: Array<[string, Record<'ltr' | 'rtl', ReaderAction>]> = [
      ['ArrowRight', { ltr: 'next', rtl: 'prev' }],
      ['ArrowLeft', { ltr: 'prev', rtl: 'next' }],
      [' ', { ltr: 'next', rtl: 'next' }],
      ['PageDown', { ltr: 'next', rtl: 'next' }],
      ['PageUp', { ltr: 'prev', rtl: 'prev' }],
      ['Home', { ltr: 'first', rtl: 'first' }],
      ['End', { ltr: 'last', rtl: 'last' }],
      ['ArrowUp', { ltr: null, rtl: null }],
      ['ArrowDown', { ltr: null, rtl: null }],
      ['x', { ltr: 'toggleHud', rtl: 'toggleHud' }],
      ['X', { ltr: 'toggleHud', rtl: 'toggleHud' }],
      ['c', { ltr: 'files', rtl: 'files' }],
      ['s', { ltr: 'settings', rtl: 'settings' }],
      ['f', { ltr: 'fullscreen', rtl: 'fullscreen' }],
      ['?', { ltr: 'shortcuts', rtl: 'shortcuts' }],
      ['Escape', { ltr: 'escape', rtl: 'escape' }],
      ['a', { ltr: null, rtl: null }],
      ['Enter', { ltr: null, rtl: null }],
    ];

    for (const direction of DIRECTIONS) {
      const ctx: InputContext = { mode: 'single', direction };
      for (const [key, expected] of expectations) {
        expect(mapKey(keyEvent(key), ctx), `${key} in single ${direction}`).toBe(
          expected[direction],
        );
      }
    }
  });

  it('leaves the long strip keys to the native scroll', () => {
    const nativeKeys = [
      'ArrowUp',
      'ArrowDown',
      'PageUp',
      'PageDown',
      ' ',
      'ArrowLeft',
      'ArrowRight',
    ];
    const expectations: Array<[string, ReaderAction]> = [
      ['Home', 'first'],
      ['End', 'last'],
      ['x', 'toggleHud'],
      ['c', 'files'],
      ['s', 'settings'],
      ['f', 'fullscreen'],
      ['?', 'shortcuts'],
      ['Escape', 'escape'],
      ['Enter', null],
    ];

    for (const direction of DIRECTIONS) {
      const ctx: InputContext = { mode: 'longStrip', direction };
      for (const key of nativeKeys) {
        expect(mapKey(keyEvent(key), ctx), `${key} in long strip ${direction}`).toBeNull();
      }
      for (const [key, expected] of expectations) {
        expect(mapKey(keyEvent(key), ctx), `${key} in long strip ${direction}`).toBe(expected);
      }
    }
  });

  it('ignores keys while a text field has focus, except Escape', () => {
    for (const tag of ['input', 'textarea', 'select', 'editable'] as const) {
      for (const ctx of contexts()) {
        for (const key of ['x', 'c', 's', 'f', '?', 'ArrowRight', 'ArrowLeft', ' ', 'Home']) {
          expect(mapKey(fieldEvent(key, tag), ctx), `${key} in ${tag}`).toBeNull();
        }
        expect(mapKey(fieldEvent('Escape', tag), ctx), `Escape in ${tag}`).toBe('escape');
      }
    }
  });

  it('does not treat non-text inputs as text fields', () => {
    for (const type of ['checkbox', 'radio', 'range', 'button']) {
      const input = document.createElement('input');
      input.type = type;
      const ctx: InputContext = { mode: 'single', direction: 'ltr' };
      expect(mapKey(keyEvent('x', { target: input }), ctx), type).toBe('toggleHud');
    }
  });

  it('ignores modified keys, except Escape', () => {
    for (const ctx of contexts()) {
      for (const modifier of ['ctrlKey', 'metaKey', 'altKey'] as const) {
        expect(mapKey(keyEvent('x', { [modifier]: true }), ctx), modifier).toBeNull();
        expect(mapKey(keyEvent('ArrowRight', { [modifier]: true }), ctx), modifier).toBeNull();
        expect(mapKey(keyEvent('Escape', { [modifier]: true }), ctx), modifier).toBe('escape');
      }
    }
  });
});

describe('mapTap', () => {
  it('mirrors the 30% side zones and 40% center zone on a single page', () => {
    const zones: Array<[number, Record<'ltr' | 'rtl', ReaderAction>]> = [
      [0, { ltr: 'prev', rtl: 'next' }],
      [0.1, { ltr: 'prev', rtl: 'next' }],
      [0.29, { ltr: 'prev', rtl: 'next' }],
      [0.3, { ltr: 'toggleHud', rtl: 'toggleHud' }],
      [0.5, { ltr: 'toggleHud', rtl: 'toggleHud' }],
      [0.7, { ltr: 'toggleHud', rtl: 'toggleHud' }],
      [0.71, { ltr: 'next', rtl: 'prev' }],
      [0.9, { ltr: 'next', rtl: 'prev' }],
      [1, { ltr: 'next', rtl: 'prev' }],
    ];

    for (const direction of DIRECTIONS) {
      const ctx: InputContext = { mode: 'single', direction };
      for (const [xRatio, expected] of zones) {
        expect(mapTap(xRatio, ctx), `tap at ${xRatio} in ${direction}`).toBe(expected[direction]);
      }
    }
  });

  it('only toggles the HUD in the long strip', () => {
    for (const direction of DIRECTIONS) {
      const ctx: InputContext = { mode: 'longStrip', direction };
      for (const xRatio of [0, 0.1, 0.5, 0.9, 1]) {
        expect(mapTap(xRatio, ctx), `tap at ${xRatio}`).toBe('toggleHud');
      }
    }
  });
});

describe('mapSwipe', () => {
  it('mirrors the swipe direction on a single page', () => {
    const swipes: Array<[number, Record<'ltr' | 'rtl', ReaderAction>]> = [
      [-120, { ltr: 'next', rtl: 'prev' }],
      [120, { ltr: 'prev', rtl: 'next' }],
      [-50, { ltr: 'next', rtl: 'prev' }],
      [50, { ltr: 'prev', rtl: 'next' }],
      [-49, { ltr: null, rtl: null }],
      [49, { ltr: null, rtl: null }],
      [0, { ltr: null, rtl: null }],
    ];

    for (const direction of DIRECTIONS) {
      const ctx: InputContext = { mode: 'single', direction };
      for (const [deltaX, expected] of swipes) {
        expect(mapSwipe(deltaX, ctx), `swipe ${deltaX} in ${direction}`).toBe(expected[direction]);
      }
    }
  });

  it('never maps a swipe in the long strip', () => {
    for (const direction of DIRECTIONS) {
      const ctx: InputContext = { mode: 'longStrip', direction };
      for (const deltaX of [-200, -120, 0, 120, 200]) {
        expect(mapSwipe(deltaX, ctx), `swipe ${deltaX}`).toBeNull();
      }
    }
  });
});
