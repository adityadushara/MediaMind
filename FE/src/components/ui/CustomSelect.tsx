"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Check } from "lucide-react";

export interface SelectOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
  badge?: string;
  color?: string;
}

interface CustomSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
  buttonClassName?: string;
  menuClassName?: string;
  size?: "xs" | "sm" | "md";
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
}

export function CustomSelect({
  value,
  onChange,
  options,
  placeholder = "Select...",
  className = "",
  buttonClassName = "",
  menuClassName = "",
  size = "sm",
  disabled = false,
  id,
  "aria-label": label,
}: CustomSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const selectedIndex = options.findIndex((opt) => opt.value === value);
  const selectedOption = options[selectedIndex];
  const expanded = isOpen && !disabled && options.length > 0;
  const activeOptionId = expanded && options[activeIndex] ? `${listId}-${activeIndex}` : undefined;

  useEffect(() => {
    if (!expanded) return;
    const handleOutside = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("pointerdown", handleOutside);
    return () => document.removeEventListener("pointerdown", handleOutside);
  }, [expanded]);

  useEffect(() => {
    if (activeOptionId) document.getElementById(activeOptionId)?.scrollIntoView?.({ block: "nearest" });
  }, [activeOptionId]);

  const selectOption = (option?: SelectOption) => {
    if (option && option.value !== value) onChange(option.value);
    setIsOpen(false);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || !options.length) return;
    switch (event.key) {
      case "Escape":
        if (!expanded) return;
        event.preventDefault();
        event.stopPropagation();
        setIsOpen(false);
        return;
      case "Enter":
      case " ":
        event.preventDefault();
        if (expanded) selectOption(options[activeIndex]);
        else {
          setActiveIndex(Math.max(selectedIndex, 0));
          setIsOpen(true);
        }
        return;
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        const direction = event.key === "ArrowDown" ? 1 : -1;
        setActiveIndex(expanded
          ? Math.min(Math.max(activeIndex + direction, 0), options.length - 1)
          : selectedIndex >= 0 ? selectedIndex : direction > 0 ? 0 : options.length - 1);
        setIsOpen(true);
        return;
      }
      case "Home":
      case "End":
        event.preventDefault();
        setActiveIndex(event.key === "Home" ? 0 : options.length - 1);
        setIsOpen(true);
        return;
      default: {
        if (event.key.length !== 1 || event.altKey || event.ctrlKey || event.metaKey) return;
        const start = expanded ? activeIndex : selectedIndex;
        for (let offset = 1; offset <= options.length; offset++) {
          const index = (start + offset) % options.length;
          if (options[index].label.toLowerCase().startsWith(event.key.toLowerCase())) {
            event.preventDefault();
            setActiveIndex(index);
            setIsOpen(true);
            return;
          }
        }
      }
    }
  };

  const sizeClasses = {
    xs: "min-h-8 px-2.5 text-xs font-medium gap-1.5 rounded-lg",
    sm: "min-h-9 px-3 text-xs font-medium gap-2 rounded-lg",
    md: "min-h-11 px-3.5 text-sm font-medium gap-2 rounded-xl",
  };

  return (
    <div
      ref={containerRef}
      className={`relative inline-block min-w-0 max-w-full text-left ${className}`}
    >
      <button
        type="button"
        id={id}
        role="combobox"
        disabled={disabled || options.length === 0}
        onKeyDown={handleKeyDown}
        onBlur={() => setIsOpen(false)}
        onClick={() => {
          if (!expanded) setActiveIndex(Math.max(selectedIndex, 0));
          setIsOpen(!expanded);
        }}
        className={`flex max-w-full items-center justify-between border bg-white text-stone-800 transition-colors hover:border-amber-300 hover:bg-amber-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:cursor-not-allowed disabled:opacity-50 ${expanded ? "border-amber-400" : "border-stone-200"} ${sizeClasses[size]} ${buttonClassName}`}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-activedescendant={activeOptionId}
      >
        <span className="flex items-center gap-1.5 truncate text-left">
          {selectedOption?.icon && (
            <span className="shrink-0" aria-hidden="true">{selectedOption.icon}</span>
          )}
          <span className="truncate">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          {selectedOption?.badge && (
            <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-800">
              {selectedOption.badge}
            </span>
          )}
        </span>
        <ChevronDown aria-hidden="true"
          className={`h-3.5 w-3.5 shrink-0 text-stone-400 transition-transform duration-200 ${
            expanded ? "rotate-180 text-amber-600" : ""
          }`}
        />
      </button>

      {expanded && (
        <div
          role="listbox"
          aria-label={label ?? "Options"}
          id={listId}
          className={`absolute left-0 z-50 mt-1.5 max-h-64 w-max min-w-full max-w-[min(20rem,80vw)] overflow-auto rounded-xl border border-stone-200 bg-white p-1 shadow-[var(--shadow-lg)] ${menuClassName}`}
        >
          {options.map((option, index) => {
            const isSelected = option.value === value;
            return (
              <div
                key={option.value}
                role="option"
                id={`${listId}-${index}`}
                aria-selected={isSelected}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectOption(option)}
                className={`flex min-h-8 w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                  index === activeIndex
                    ? "bg-[var(--primary-soft)] text-[var(--primary-hover)]"
                    : isSelected ? "font-semibold text-stone-900" : "text-stone-600"
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  {option.icon && (
                    <span className="shrink-0" aria-hidden="true">{option.icon}</span>
                  )}
                  <span className="truncate">{option.label}</span>
                  {option.badge && (
                    <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-800">
                      {option.badge}
                    </span>
                  )}
                </span>
                {isSelected && (
                  <Check className="ml-2 size-3.5 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
