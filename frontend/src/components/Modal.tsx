import { s } from "../styles/classes";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useRef } from "react";
import type { ReactNode } from "react";

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={s("modal-backdrop")} />
        <Dialog.Content
          className={s(`modal${wide ? " modal-wide" : ""}`)}
          aria-describedby={subtitle ? undefined : undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            closeRef.current?.focus();
          }}
        >
          <header className={s("modal-head")}>
            <div>
              <Dialog.Title asChild>
                <h3>{title}</h3>
              </Dialog.Title>
              {subtitle ? (
                <Dialog.Description className={s("modal-sub")}>
                  {subtitle}
                </Dialog.Description>
              ) : null}
            </div>
            <Dialog.Close asChild>
              <button
                ref={closeRef}
                className={s("icon-button")}
                type="button"
                aria-label="Close dialog"
                title="Close"
              >
                <X size={15} />
              </button>
            </Dialog.Close>
          </header>
          <div className={s("modal-body")}>{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
