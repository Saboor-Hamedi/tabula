import { useEffect, useMemo, useReducer, useRef } from 'react';
import { clampPromptInput, countWords } from '../../core/utils/promptGuard';
import { NOTE_COLORS } from './colors';
import { clampPoint, type Size } from './geometry';
import {
  sizeOf,
  type BoardItem,
  type NoteColor,
  type NoteItem,
  type StickerItem,
} from './types';

export const MAX_NOTE_WORDS = 200;

/**
 * Strips Markdown symbols (fences, tables, headings, bold/italic markers, backticks, rules)
 * so sticky notes only show clean, readable plain text.
 */
export function stripNoteMarkdown(raw: string): string {
  const withoutFences = raw.replace(/```[\s\S]*?```/g, '').trim();
  const base = withoutFences.length > 0 ? withoutFences : raw;
  return base
    .replace(/^\s*\|.*\|\s*$/gm, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s.,;:!?)]|$)/g, '$1$2')
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s.,;:!?)]|$)/g, '$1$2')
    .replace(/[*`~#_]{2,}/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Cleans and clamps note text to a strict 200-word maximum.
 * Strips fenced code/chart blocks and Markdown symbols so notes stay clean prose.
 */
export function clampNoteText(raw: string): string {
  return clampPromptInput(stripNoteMarkdown(raw), MAX_NOTE_WORDS);
}

export { countWords as countNoteWords };

/* ------------------------------------------------------------------ */
/* Factories                                                           */
/* ------------------------------------------------------------------ */

const createId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;

const randomTilt = (): number => Math.round((Math.random() * 7 - 3.5) * 10) / 10;

export function createNote(overrides: Partial<Omit<NoteItem, 'kind' | 'id'>> = {}): NoteItem {
  const rawText = typeof overrides.text === 'string' ? overrides.text : '';
  return {
    id: createId(),
    kind: 'note',
    x: 0,
    y: 0,
    z: 0,
    rotate: randomTilt(),
    color: 'butter',
    ...overrides,
    text: clampNoteText(rawText),
  };
}

export function createSticker(
  emoji: string,
  overrides: Partial<Omit<StickerItem, 'kind' | 'id' | 'emoji'>> = {},
): StickerItem {
  return {
    id: createId(),
    kind: 'sticker',
    emoji,
    x: 0,
    y: 0,
    z: 0,
    rotate: Math.round((Math.random() * 30 - 15) * 10) / 10,
    ...overrides,
  };
}

/* ------------------------------------------------------------------ */
/* Reducer                                                             */
/* ------------------------------------------------------------------ */

interface BoardState {
  items: BoardItem[];
  topZ: number;
}

type Action =
  | { type: 'add'; item: BoardItem }
  | { type: 'text'; id: string; text: string }
  | { type: 'color'; id: string; color: NoteColor }
  | { type: 'move'; id: string; x: number; y: number }
  | { type: 'raise'; id: string }
  | { type: 'remove'; id: string }
  | { type: 'clear' }
  | { type: 'fit'; size: Size };

function patch(
  state: BoardState,
  id: string,
  update: (item: BoardItem) => BoardItem,
): BoardState {
  let changed = false;
  const items = state.items.map((item) => {
    if (item.id !== id) return item;
    const next = update(item);
    if (next !== item) changed = true;
    return next;
  });
  return changed ? { ...state, items } : state;
}

function reducer(state: BoardState, action: Action): BoardState {
  switch (action.type) {
    case 'add': {
      const z = state.topZ + 1;
      return { items: [...state.items, { ...action.item, z }], topZ: z };
    }
    case 'text': {
      const clamped = clampPromptInput(action.text, MAX_NOTE_WORDS);
      return patch(state, action.id, (item) =>
        item.kind === 'note' && item.text !== clamped ? { ...item, text: clamped } : item,
      );
    }
    case 'color':
      return patch(state, action.id, (item) =>
        item.kind === 'note' && item.color !== action.color
          ? { ...item, color: action.color }
          : item,
      );
    case 'move':
      return patch(state, action.id, (item) =>
        item.x === action.x && item.y === action.y ? item : { ...item, x: action.x, y: action.y },
      );
    case 'raise': {
      const target = state.items.find((item) => item.id === action.id);
      if (!target || target.z === state.topZ) return state;
      const z = state.topZ + 1;
      return {
        items: state.items.map((item) => (item.id === action.id ? { ...item, z } : item)),
        topZ: z,
      };
    }
    case 'remove':
      return state.items.some((item) => item.id === action.id)
        ? { ...state, items: state.items.filter((item) => item.id !== action.id) }
        : state;
    case 'clear':
      return state.items.length ? { items: [], topZ: 0 } : state;
    case 'fit': {
      let changed = false;
      const items = state.items.map((item) => {
        const s = sizeOf(item);
        const p = clampPoint(action.size, item.x, item.y, s, s);
        if (p.x === item.x && p.y === item.y) return item;
        changed = true;
        return { ...item, x: p.x, y: p.y };
      });
      return changed ? { ...state, items } : state;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function isBoardItem(value: unknown): value is BoardItem {
  if (typeof value !== 'object' || value === null) return false;
  const o = value as Record<string, unknown>;
  if (!(typeof o.id === 'string' && isNum(o.x) && isNum(o.y) && isNum(o.rotate) && isNum(o.z))) {
    return false;
  }
  if (o.kind === 'note') {
    return typeof o.text === 'string' && typeof o.color === 'string' && o.color in NOTE_COLORS;
  }
  return o.kind === 'sticker' && typeof o.emoji === 'string';
}

function loadItems(key: string): BoardItem[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isBoardItem)
      .map((item) =>
        item.kind === 'note' ? { ...item, text: clampNoteText(item.text) } : item,
      );
  } catch {
    return [];
  }
}

function saveItems(key: string, items: BoardItem[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    /* storage full or unavailable */
  }
}

export function addNoteToBoard(
  text: string,
  color: NoteColor = 'butter',
  storageKey = 'tabula-sticky-notes:v1',
): NoteItem {
  const current = loadItems(storageKey) ?? [];
  const width = 360;
  const height = 420;
  const jitter = () => (Math.random() - 0.5) * 60;
  const note = createNote({
    color,
    text,
    x: Math.max(16, (width - 180) / 2 + jitter()),
    y: Math.max(16, (height - 180) / 2 + jitter()),
  });
  saveItems(storageKey, [...current, note]);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('tabula:note-added', { detail: note }));
  }
  return note;
}

export function clearBoardNotes(storageKey = 'tabula-sticky-notes:v1'): void {
  try {
    saveItems(storageKey, []);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(storageKey, '[]');
    }
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('tabula:board-cleared'));
  }
}

/* ------------------------------------------------------------------ */
/* Hook                                                                */
/* ------------------------------------------------------------------ */

export function useBoard(storageKey: string, initialItems: readonly BoardItem[] = []) {
  const [state, dispatch] = useReducer(reducer, undefined, (): BoardState => {
    const items = loadItems(storageKey) ?? [...initialItems];
    return { items, topZ: items.reduce((max, item) => Math.max(max, item.z), 0) };
  });

  // Listen for externally added notes or board clearing (e.g. from chat responses or clear history)
  useEffect(() => {
    const handleNoteAdded = (event: Event) => {
      const custom = event as CustomEvent<NoteItem>;
      if (custom.detail) {
        dispatch({ type: 'add', item: custom.detail });
      }
    };
    const handleBoardCleared = () => {
      dispatch({ type: 'clear' });
    };
    window.addEventListener('tabula:note-added', handleNoteAdded);
    window.addEventListener('tabula:board-cleared', handleBoardCleared);
    return () => {
      window.removeEventListener('tabula:note-added', handleNoteAdded);
      window.removeEventListener('tabula:board-cleared', handleBoardCleared);
    };
  }, []);

  // Save shortly after changes settle, and once more when the page is hidden.
  const latest = useRef(state.items);
  latest.current = state.items;

  useEffect(() => {
    const id = window.setTimeout(() => saveItems(storageKey, state.items), 250);
    return () => window.clearTimeout(id);
  }, [storageKey, state.items]);

  useEffect(() => {
    const flush = () => saveItems(storageKey, latest.current);
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [storageKey]);

  const actions = useMemo(
    () => ({
      add: (item: BoardItem) => dispatch({ type: 'add', item }),
      setText: (id: string, text: string) => dispatch({ type: 'text', id, text }),
      setColor: (id: string, color: NoteColor) => dispatch({ type: 'color', id, color }),
      move: (id: string, x: number, y: number) => dispatch({ type: 'move', id, x, y }),
      raise: (id: string) => dispatch({ type: 'raise', id }),
      remove: (id: string) => dispatch({ type: 'remove', id }),
      clear: () => dispatch({ type: 'clear' }),
      fit: (size: Size) => dispatch({ type: 'fit', size }),
    }),
    [],
  );

  return { items: state.items, ...actions };
}
