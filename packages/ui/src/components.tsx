import type { ComponentChildren, InputHTMLAttributes, JSX } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';

type ButtonProps = Omit<JSX.IntrinsicElements['button'], 'class' | 'type'> & {
  kind?: 'primary' | 'secondary' | 'text';
  type?: 'button' | 'submit';
  big?: boolean;
  square?: boolean;
  /** Keeps the focus where it is while something is running, unlike `disabled`. */
  busy?: boolean;
  class?: string;
};

export function Button({
  kind = 'secondary',
  type = 'button',
  big,
  square,
  busy,
  class: extra,
  onClick,
  ...rest
}: ButtonProps) {
  const names = ['button', kind, big && 'big', square && 'square', extra].filter(Boolean);
  return (
    <button
      {...rest}
      type={type}
      class={names.join(' ')}
      aria-disabled={busy || undefined}
      onClick={(event) => {
        if (busy) event.preventDefault();
        else onClick?.(event);
      }}
    />
  );
}

interface FieldProps {
  label: string;
  hint?: ComponentChildren;
  error?: string | null | undefined;
}

type InputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'class' | 'id' | 'onInput' | 'value' | 'type' | 'list' | 'role'
> &
  FieldProps & {
    type?: 'text' | 'password';
    value: string;
    onValue(value: string): void;
    /** Offers to show the typed password. */
    reveal?: boolean;
    mono?: boolean;
  };

const describedBy = (id: string, hint: unknown, error: unknown) =>
  [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;

function Wrap({
  id,
  label,
  hint,
  error,
  children,
}: FieldProps & { id: string; children: ComponentChildren }) {
  return (
    <div class="field">
      <label for={id}>{label}</label>
      {children}
      {hint && (
        <p class="small" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {error && (
        <p class="field-error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function Input({
  label,
  hint,
  error,
  value,
  onValue,
  reveal,
  mono,
  type = 'text',
  autoFocus,
  ...rest
}: InputProps) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  // Browsers follow the attribute only once per page load and in dialogs.
  useEffect(() => {
    if (autoFocus) field.current?.focus();
  }, []);
  const [shown, setShown] = useState(false);
  const input = (
    <input
      {...rest}
      ref={field}
      autoFocus={autoFocus}
      id={id}
      class={mono ? 'input mono' : 'input'}
      // The types of Preact want one literal per kind of input.
      type={(shown ? 'text' : type) as 'text'}
      value={value}
      onInput={(event) => onValue(event.currentTarget.value)}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy(id, hint, error)}
    />
  );
  return (
    <Wrap id={id} label={label} hint={hint} error={error}>
      {reveal ? (
        <div class="input-action">
          {input}
          <Button kind="text" aria-controls={id} onClick={() => setShown(!shown)}>
            {shown ? 'Verbergen' : 'Anzeigen'}
          </Button>
        </div>
      ) : (
        input
      )}
    </Wrap>
  );
}

export function TextArea({
  label,
  hint,
  error,
  value,
  onValue,
  mono,
  ...rest
}: Omit<JSX.IntrinsicElements['textarea'], 'class' | 'id' | 'onInput' | 'value'> &
  FieldProps & { value: string; onValue(value: string): void; mono?: boolean }) {
  const id = useId();
  return (
    <Wrap id={id} label={label} hint={hint} error={error}>
      <textarea
        {...rest}
        id={id}
        class={mono ? 'input mono' : 'input'}
        value={value}
        onInput={(event) => onValue(event.currentTarget.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
      />
    </Wrap>
  );
}

export function Select<T extends string | number>({
  label,
  hint,
  error,
  value,
  options,
  onValue,
}: FieldProps & { value: T; options: [T, string][]; onValue(value: T): void }) {
  const id = useId();
  return (
    <Wrap id={id} label={label} hint={hint} error={error}>
      <select
        id={id}
        class="input"
        value={String(value)}
        aria-describedby={describedBy(id, hint, error)}
        onChange={(event) => {
          const choice = options[event.currentTarget.selectedIndex];
          if (choice) onValue(choice[0]);
        }}
      >
        {options.map(([key, text]) => (
          <option key={key} value={String(key)}>
            {text}
          </option>
        ))}
      </select>
    </Wrap>
  );
}

export function Radio({
  name,
  label,
  hint,
  checked,
  onSelect,
}: {
  name: string;
  label: string;
  hint: string;
  checked: boolean;
  onSelect(): void;
}) {
  return (
    <label class="choice">
      <input type="radio" name={name} checked={checked} onChange={onSelect} />
      <span>
        {label}
        <span class="small">{hint}</span>
      </span>
    </label>
  );
}

export function Checkbox({
  label,
  checked,
  onValue,
}: {
  label: string;
  checked: boolean;
  onValue(checked: boolean): void;
}) {
  return (
    <label class="check">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onValue(event.currentTarget.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

/** Announced to screen readers as soon as it appears. */
export function Problem({ children }: { children: ComponentChildren }) {
  return children ? (
    <div class="notice" role="alert">
      {children}
    </div>
  ) : null;
}

export function Segment<T extends string>({
  label,
  value,
  options,
  onValue,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onValue(value: T): void;
}) {
  return (
    <div class="segment" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={key === value ? 'true' : 'false'}
          onClick={() => onValue(key)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** Native dialog: keeps the focus inside, closes with Escape and returns the focus afterwards. */
export function Dialog({
  title,
  wide,
  onClose,
  children,
}: {
  title: string;
  wide?: boolean;
  onClose(): void;
  children: ComponentChildren;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    const before = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      class={wide ? 'dialog wide-dialog' : 'dialog'}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div class="dialog-body">
        <h2 class="h2" id={id}>
          {title}
        </h2>
        {children}
      </div>
    </dialog>
  );
}

interface ToastContent {
  text: string;
  action?: { label: string; run(): void };
}

let showToast: ((toast: ToastContent) => void) | null = null;

export const toast = (text: string, action?: ToastContent['action']): void =>
  showToast?.({ text, ...(action && { action }) });

export function ToastArea() {
  const [current, setCurrent] = useState<ToastContent | null>(null);
  useEffect(() => {
    showToast = setCurrent;
    return () => {
      showToast = null;
    };
  }, []);
  useEffect(() => {
    if (!current) return;
    // Longer with a button, so that it can be reached with the keyboard.
    const timer = setTimeout(() => setCurrent(null), current.action ? 10_000 : 4000);
    return () => clearTimeout(timer);
  }, [current]);
  return (
    <div role="status">
      {current && (
        <div class="toast">
          <span class="toast-text">{current.text}</span>
          {current.action && (
            <Button
              kind="text"
              onClick={() => {
                current.action?.run();
                setCurrent(null);
              }}
            >
              {current.action.label}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
