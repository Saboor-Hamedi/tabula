import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { EmptyPlaceholder } from '../common/EmptyPlaceholder';
import { FileIcon, PlusIcon } from '../common/Icons';
import { countNoteWords, createNote, MAX_NOTE_WORDS, useBoard } from './board-state';
import { NOTE_COLORS, NOTE_COLOR_ORDER } from './colors';
import { NoteCard } from './NoteCard';
import { Toolbar } from './Toolbar';
import { type BoardItem, type NoteColor, type NoteItem } from './types';

export interface StickyBoardProps {
  /** localStorage key. Use a different key for each board. */
  storageKey?: string;
  /** Shown the first time, before anything has been saved. */
  initialItems?: readonly BoardItem[];
  className?: string;
}

export function StickyBoard({
  storageKey = 'tabula-sticky-notes:v1',
  initialItems,
  className = '',
}: StickyBoardProps) {
  const board = useBoard(storageKey, initialItems);
  const [lastAddedId, setLastAddedId] = useState<string | null>(null);
  const [expandedNoteId, setExpandedNoteId] = useState<string | null>(null);
  const { add } = board;

  const addNote = useCallback(
    (color: NoteColor) => {
      const note = createNote({ color, text: '' });
      add(note);
      setLastAddedId(note.id);
    },
    [add],
  );

  const noteItems = board.items.filter((item): item is NoteItem => item.kind === 'note');
  const expandedNote = noteItems.find((n) => n.id === expandedNoteId);

  // Close modal on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && expandedNoteId) {
        setExpandedNoteId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [expandedNoteId]);

  return (
    <section className={`sticky-board-root ${className}`}>
      {noteItems.length > 0 ? (
        <Toolbar
          count={noteItems.length}
          onAddNote={addNote}
          onClear={board.clear}
        />
      ) : null}

      <div
        role="region"
        aria-label="Studio notes"
        className={`sticky-board-canvas ${noteItems.length === 0 ? 'is-empty' : 'sticky-notes-3col'}`}
      >
        {noteItems.length === 0 ? (
          <EmptyPlaceholder
            icon={<FileIcon size={17} />}
            title="No notes yet"
            description="Capture findings and takeaways alongside your data."
            action={
              <button
                type="button"
                className="btn btn-small"
                onClick={() => addNote('butter')}
              >
                <PlusIcon size={13} />
                <span>New note</span>
              </button>
            }
          />
        ) : (
          noteItems.map((item) => (
            <NoteCard
              key={item.id}
              item={item}
              autoFocus={item.id === lastAddedId}
              onText={board.setText}
              onColor={board.setColor}
              onRaise={board.raise}
              onRemove={board.remove}
              onExpand={(id) => setExpandedNoteId(id)}
            />
          ))
        )}
      </div>

      {/* Bigger Note Modal — portaled to document.body so it always centers on the full viewport */}
      {expandedNote &&
        createPortal(
          <div
            className="note-modal-backdrop"
            onClick={() => setExpandedNoteId(null)}
            role="dialog"
            aria-modal="true"
            aria-label="Expanded note"
          >
            <div
              className="note-modal-dialog"
              data-note-tone={expandedNote.color}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="note-modal-header">
                <div className="note-modal-title-group">
                  <span className="note-modal-wordcount">
                    {countNoteWords(expandedNote.text)} / {MAX_NOTE_WORDS} words
                  </span>
                </div>

                <div className="note-modal-actions">
                  <button
                    type="button"
                    className="note-modal-tone-btn"
                    onClick={() => {
                      const idx = NOTE_COLOR_ORDER.indexOf(expandedNote.color);
                      const nextColor = NOTE_COLOR_ORDER[(idx + 1) % NOTE_COLOR_ORDER.length];
                      board.setColor(expandedNote.id, nextColor);
                    }}
                    title="Switch note tone"
                  >
                    Tone: {NOTE_COLORS[expandedNote.color]?.label || 'Butter'}
                  </button>

                  <button
                    type="button"
                    className="note-modal-close-btn"
                    onClick={() => setExpandedNoteId(null)}
                    title="Close note (Esc)"
                    aria-label="Close note"
                  >
                    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                      <line x1="3" y1="3" x2="13" y2="13" />
                      <line x1="13" y1="3" x2="3" y2="13" />
                    </svg>
                  </button>
                </div>
              </div>

              <div className="note-modal-body">
                <textarea
                  autoFocus
                  value={expandedNote.text}
                  onChange={(e) => board.setText(expandedNote.id, e.target.value)}
                  placeholder="Capture a detailed finding or working note…"
                  className="note-modal-textarea"
                />
              </div>
            </div>
          </div>,
          document.body,
        )}
    </section>
  );
}
