"use client";

import React, { useLayoutEffect, useId, useRef } from "react";
import { AlertTriangle, Trash2, X, Loader2, Unlink } from "lucide-react";
import { twMerge } from "tailwind-merge";

let activeDialogs = 0;
let previousOverflow = "";

export function ModalShell({
  onClose,
  labelledBy,
  describedBy,
  className,
  children,
}: {
  onClose: () => void;
  labelledBy: string;
  describedBy?: string;
  className: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement;
    if (activeDialogs++ === 0) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    dialog.querySelector<HTMLElement>("[data-initial-focus]")?.focus();

    return () => {
      const shouldRestoreFocus = dialog.contains(document.activeElement) || document.activeElement === document.body;
      if (typeof dialog.close === "function") dialog.close();
      else dialog.removeAttribute("open");
      if (--activeDialogs === 0) document.body.style.overflow = previousOverflow;
      if (shouldRestoreFocus && opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-modal="true"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      className={twMerge("m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] overflow-auto overscroll-contain rounded-[1.5rem] border border-stone-200 bg-white text-stone-900 shadow-2xl backdrop:bg-stone-950/55 backdrop:backdrop-blur-sm sm:max-h-[calc(100dvh-3rem)]", className)}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
      }}
    >
      {children}
    </dialog>
  );
}

export interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  variant?: "danger" | "warning" | "default";
  icon?: "trash" | "unlink" | "warning";
  isLoading?: boolean;
}

export function ConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmText = "Delete",
  cancelText = "Cancel",
  variant = "danger",
  icon = "trash",
  isLoading = false,
}: ConfirmModalProps) {
  const titleId = useId();
  const descriptionId = useId();

  if (!isOpen) return null;

  const renderIcon = () => {
    if (icon === "unlink") {
      return <Unlink className="h-5 w-5" />;
    }
    if (icon === "warning" || variant === "warning") {
      return <AlertTriangle className="h-5 w-5" />;
    }
    return <Trash2 className="h-5 w-5" />;
  };

  return (
    <ModalShell
      labelledBy={titleId}
      describedBy={descriptionId}
      className="max-w-md"
      onClose={() => {
        if (!isLoading) onClose();
      }}
    >
      <div className="relative">
        {/* Close button */}
        <button
          type="button"
          onClick={onClose}
          disabled={isLoading}
          className="absolute right-4 top-4 grid size-10 place-items-center rounded-xl text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-2 focus-visible:outline-amber-600 disabled:opacity-50"
          aria-label="Close dialog"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="p-6 md:p-7">
          {/* Header with Icon Badge */}
          <div className="mb-4 flex items-center gap-3.5 pr-9">
            <div
              className={`h-11 w-11 rounded-2xl flex items-center justify-center shrink-0 shadow-xs ${
                variant === "danger"
                  ? "bg-rose-50 border border-rose-200/80 text-rose-600"
                  : variant === "warning"
                  ? "bg-amber-50 border border-amber-200/80 text-amber-600"
                  : "bg-stone-100 border border-stone-200 text-stone-700"
              }`}
            >
              {renderIcon()}
            </div>
            <div>
              <h3
                id={titleId}
                className="text-xl font-semibold leading-tight tracking-tight text-stone-900"
              >
                {title}
              </h3>
              <span className="text-[11px] font-semibold tracking-wide uppercase text-stone-400">
                {variant === "danger" ? "Action Confirmation" : "Confirmation Required"}
              </span>
            </div>
          </div>

          {/* Description */}
          <div id={descriptionId} className="mb-6 text-sm leading-relaxed text-stone-600">
            {description}
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-stone-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isLoading}
              data-initial-focus
              className="min-h-11 rounded-xl border border-stone-200 px-4 text-sm font-semibold text-stone-700 transition-colors hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-amber-600 disabled:opacity-50"
            >
              {cancelText}
            </button>

            <button
              type="button"
              onClick={onConfirm}
              disabled={isLoading}
              className={`flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:opacity-60 ${
                variant === "danger"
                  ? "bg-rose-600 hover:bg-rose-700 shadow-rose-600/20"
                  : "bg-amber-600 hover:bg-amber-700"
              }`}
            >
              {isLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{confirmText}</span>
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
