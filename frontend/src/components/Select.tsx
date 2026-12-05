import { s } from "../styles/classes";
import * as Popover from "@radix-ui/react-popover";
import { ChevronDown } from "lucide-react";
import {
  Children,
  isValidElement,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  ChangeEvent,
  KeyboardEvent,
  ReactNode,
  SelectHTMLAttributes,
} from "react";

interface OptionRow {
  value: string;
  label: string;
  disabled: boolean;
}

function readOptions(children: ReactNode): OptionRow[] {
  const rows: OptionRow[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>(child)) {
      return;
    }
    if (child.type !== "option") return;
    const label = String(
      Array.isArray(child.props.children)
        ? child.props.children.join("")
        : child.props.children ?? "",
    ).trim();
    rows.push({
      value: String(child.props.value ?? ""),
      label,
      disabled: Boolean(child.props.disabled),
    });
  });
  return rows;
}

export interface SelectProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "value" | "children"> {
  value: string | number;
  onChange: (event: ChangeEvent<HTMLSelectElement>) => void;
  children: ReactNode;
}

export function Select({
  value,
  onChange,
  children,
  className = "",
  disabled = false,
  ...rest
}: SelectProps) {
  const options = useMemo(() => readOptions(children), [children]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);

  const selected = options.find((option) => option.value === String(value));
  const placeholder = options[0]?.value === "" ? options[0] : null;
  const visible = options.filter((option) => {
    if (option.value === "" && option.label.toLowerCase().startsWith("choose")) {
      return false;
    }
    if (!query.trim()) return true;
    return option.label.toLowerCase().includes(query.trim().toLowerCase());
  });

  const choose = (option: OptionRow) => {
    if (option.disabled) return;
    onChange({ target: { value: option.value } } as ChangeEvent<HTMLSelectElement>);
    setOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((current) => Math.min(visible.length - 1, current + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((current) => Math.max(0, current - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = visible[active];
      if (option) choose(option);
    }
  };

  return (
    <div className={s(`select combo-host ${className}`.trim())}>
      <Popover.Root
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) {
            setQuery("");
            setActive(0);
          }
        }}
      >
        <Popover.Trigger asChild>
          <button
            type="button"
            className={s("combo-button")}
            aria-label={rest["aria-label"] || selected?.label || placeholder?.label || "Select"}
            disabled={disabled}
          >
            <span className={s("combo-label")}>
              {selected?.label || placeholder?.label || ""}
            </span>
            <ChevronDown size={14} />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            className={s("combo-popup")}
            sideOffset={4}
            align="start"
            style={{ width: "var(--radix-popover-trigger-width)" }}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              searchRef.current?.focus();
            }}
          >
            <input
              ref={searchRef}
              className={s("combo-search")}
              value={query}
              placeholder="Search options."
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
            />
            <div className={s("combo-list")} role="listbox">
              {visible.length ? (
                visible.map((option, index) => (
                  <button
                    key={`${option.value}:${option.label}`}
                    type="button"
                    role="option"
                    aria-selected={option.value === String(value)}
                    className={s(`combo-option${option.value === String(value) ? " is-selected" : ""}${
                      index === active ? " is-active" : ""
                    }`)}
                    disabled={option.disabled}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => choose(option)}
                  >
                    {option.label}
                  </button>
                ))
              ) : (
                <div className={s("combo-empty")}>No options.</div>
              )}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <select
        {...rest}
        className={s("combo-native")}
        value={value}
        onChange={onChange}
        tabIndex={-1}
        aria-hidden="true"
      >
        {children}
      </select>
    </div>
  );
}
