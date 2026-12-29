import { useEffect, useState } from 'react';
import { TextInput } from '@carbon/react';
import { Checkmark, Edit } from '@carbon/icons-react';

const focus = (node: HTMLInputElement | null) => node?.focus({ preventScroll: true });

/**
 * One property as a line: the name on the left, the value on the right. A click turns the value into a field in the same
 * place. It saves when the field is left or on Enter; Escape keeps the old value.
 */
export function PropertyLine({
  id,
  label,
  value,
  suffix,
  written = [value, suffix].filter(Boolean).join(' '),
  empty,
  placeholder,
  numeric,
  strong,
  startOpen,
  validate,
  onSave,
}: {
  id: string;
  label: string;
  /** The value as it is typed; empty when there is none. */
  value: string;
  suffix?: string;
  /** The value as it is read while nobody types; the value and its suffix unless given. */
  written?: string;
  /** Shown while there is no value. */
  empty: string;
  placeholder?: string;
  numeric?: boolean;
  /** The most important line of its block. */
  strong?: boolean;
  startOpen?: boolean;
  /** The message for a text that cannot be saved, or null. */
  validate?: (text: string) => string | null;
  /** Without it the line only shows the value. */
  onSave?: (text: string) => Promise<unknown>;
}) {
  const [text, setText] = useState<string | null>(startOpen && onSave ? value : null);
  const [failure, setFailure] = useState<string | null>(null);
  // The check in place of the pencil says that it was saved; a message would cover the panel.
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(false), 2500);
    return () => window.clearTimeout(timer);
  }, [saved]);
  const className = `inv-line${strong ? ' inv-line--strong' : ''}`;
  const shown = value ? <b>{written}</b> : <em>{empty}</em>;

  if (!onSave)
    return (
      <div className={`${className} inv-line--fixed`}>
        <span>{label}</span>
        {shown}
      </div>
    );
  if (text === null)
    return (
      <button
        type="button"
        className={className}
        aria-label={`${label}: ${value ? written : empty}. Change`}
        onClick={() => setText(value)}
      >
        <span>{label}</span>
        {shown}
        {saved ? <Checkmark className="inv-line__saved" aria-label="Saved" /> : <Edit aria-hidden="true" />}
      </button>
    );

  const problem = validate?.(text.trim()) ?? null;
  const leave = async () => {
    const next = text.trim();
    if (next === value || problem) {
      setText(null);
      setFailure(null);
      return;
    }
    try {
      await onSave(next);
      setText(null);
      setFailure(null);
      setSaved(true);
    } catch (error) {
      setFailure(error instanceof Error && error.message ? error.message : 'Not saved. Try again.');
    }
  };
  return (
    <div className={`${className} inv-line--open`}>
      <label htmlFor={id}>{label}</label>
      <TextInput
        id={id}
        ref={focus}
        labelText={label}
        hideLabel
        size="sm"
        inputMode={numeric ? 'decimal' : undefined}
        autoComplete="off"
        value={text}
        placeholder={placeholder}
        invalid={!!(problem ?? failure)}
        invalidText={problem ?? failure}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => {
          setText(event.target.value);
          setFailure(null);
        }}
        onBlur={() => void leave()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === 'Escape') {
            event.stopPropagation();
            setText(null);
            setFailure(null);
          }
        }}
      />
      {suffix && <span>{suffix}</span>}
    </div>
  );
}
