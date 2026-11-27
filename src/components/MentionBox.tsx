import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { applyMention, matchPeople, mentionAt } from '../mentions.ts';
import type { Person } from '../types.ts';
import { Avatar } from './bits.tsx';

interface Props {
  value: string;
  onChange: (value: string) => void;
  /** Everyone the "@" menu can offer, already merged and in order. */
  people: Person[];
  /** Names the menu for screen readers; must be unique on the page. */
  listId: string;
  listLabel: string;
  placeholder: string;
  rows?: number;
  /** Ctrl+Enter (or ⌘+Enter). */
  onSubmit: () => void;
}

/**
 * A message box with an "@" menu: type "@" and the start of a login or a name, choose with
 * the arrows and Enter or Tab, or with the mouse. Escape closes the menu and nothing else.
 * The task conversation, the group discussion and the new-topic form share it.
 */
export function MentionBox({ value, onChange, people, listId, listLabel, placeholder, rows = 3, onSubmit }: Props) {
  const [caret, setCaret] = useState(-1);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const nextCaret = useRef<number | null>(null);

  const query = focused && caret >= 0 ? mentionAt(value, caret) : null;
  const options = useMemo(
    () => (query && dismissed !== query.start ? matchPeople(people, query.text) : []),
    [people, query?.start, query?.text, dismissed],
  );
  const open = options.length > 0;
  const chosen = Math.min(active, options.length - 1);
  useEffect(() => setActive(0), [query?.text]);
  useEffect(() => {
    if (!query) setDismissed(null);
  }, [query]);

  const sync = (el: HTMLTextAreaElement) => setCaret(el.selectionStart === el.selectionEnd ? el.selectionStart : -1);

  const pick = (p: Person) => {
    if (!query) return;
    const next = applyMention(value, query, p.login);
    nextCaret.current = next.caret;
    onChange(next.value);
  };
  useLayoutEffect(() => {
    if (nextCaret.current === null || !box.current) return;
    box.current.focus();
    box.current.setSelectionRange(nextCaret.current, nextCaret.current);
    setCaret(nextCaret.current);
    nextCaret.current = null;
  }, [value]);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((chosen + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
        return;
      }
      if ((e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.shiftKey) || (e.key === 'Tab' && !e.shiftKey)) {
        e.preventDefault();
        pick(options[chosen]);
        return;
      }
      if (e.key === 'Escape') {
        // closes the menu only, not the panel or the dialog around it
        e.preventDefault();
        e.stopPropagation();
        setDismissed(query!.start);
        return;
      }
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      onSubmit();
    }
  };

  return (
    <div className="conv__field">
      {open && (
        <ul className="mentions" id={listId} role="listbox" aria-label={listLabel}>
          {options.map((p, i) => (
            <li
              key={p.login}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === chosen}
              className={i === chosen ? 'is-active' : undefined}
              // mousedown, not click: the box must keep the focus and the caret
              onMouseDown={(e) => {
                e.preventDefault();
                pick(p);
              }}
              onMouseEnter={() => setActive(i)}
            >
              <Avatar person={p} size={20} />
              <b>@{p.login}</b>
              {p.name && p.name !== p.login && <span className="muted">{p.name}</span>}
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={box}
        value={value}
        rows={rows}
        placeholder={placeholder}
        aria-label={placeholder}
        aria-autocomplete="list"
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${chosen}` : undefined}
        onChange={(e) => {
          onChange(e.target.value);
          sync(e.target);
        }}
        onSelect={(e) => sync(e.currentTarget)}
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          setFocused(true);
          sync(e.currentTarget);
        }}
        onBlur={() => setFocused(false)}
      />
    </div>
  );
}
