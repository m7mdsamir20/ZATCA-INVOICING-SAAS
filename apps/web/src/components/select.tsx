'use client';

import * as RadixSelect from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import { useLocale } from 'next-intl';
import { cx } from './ui';

/**
 * The one select of the app (docs/DESIGN.md "Select"): form fields and list filters both use it, so
 * no page falls back to the browser's own drop-down. Built on Radix Select for keyboard support,
 * typeahead and RTL; inside a <form> Radix renders a hidden native select, so FormData still works.
 */

export type SelectOption = { value: string; label: string };

export const selectTriggerClass =
  'group flex h-9 w-full items-center justify-between gap-2 rounded-md border border-rule-strong bg-sheet px-3 text-start text-sm text-ink ' +
  'hover:border-ledger/60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ledger ' +
  'data-[state=open]:border-ledger aria-[invalid=true]:border-st-bad ' +
  'disabled:cursor-not-allowed disabled:bg-paper disabled:text-muted disabled:hover:border-rule-strong';

export function Select({
  id,
  name,
  value,
  defaultValue,
  onValueChange,
  options,
  placeholder,
  disabled,
  required,
  invalid,
  describedBy,
  className,
  ariaLabel,
}: {
  id?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Values must not be empty: an empty value means "nothing chosen" and shows the placeholder. */
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean;
  describedBy?: string | undefined;
  className?: string;
  ariaLabel?: string;
}) {
  const locale = useLocale();
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  return (
    <RadixSelect.Root
      dir={dir}
      {...(name ? { name } : {})}
      {...(value !== undefined ? { value } : {})}
      {...(defaultValue !== undefined ? { defaultValue } : {})}
      {...(onValueChange ? { onValueChange } : {})}
      {...(disabled ? { disabled } : {})}
      {...(required ? { required } : {})}
    >
      <RadixSelect.Trigger
        id={id}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        aria-label={ariaLabel}
        className={cx(selectTriggerClass, className)}
      >
        <span className="min-w-0 truncate">
          <RadixSelect.Value placeholder={<span className="text-muted/70">{placeholder}</span>} />
        </span>
        <RadixSelect.Icon className="shrink-0 text-muted transition-transform duration-150 group-data-[state=open]:rotate-180 motion-reduce:transition-none">
          <ChevronDown className="size-4" aria-hidden />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          className="z-50 max-h-[min(20rem,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-md border border-rule bg-sheet text-sm text-ink shadow-[0_8px_24px_-8px_rgb(24_33_30/0.25)]"
        >
          <RadixSelect.Viewport className="p-1">
            {options.map((o) => (
              <RadixSelect.Item
                key={o.value}
                value={o.value}
                className="relative flex h-8 cursor-default select-none items-center rounded-sm pe-8 ps-2.5 outline-none data-[highlighted]:bg-paper data-[state=checked]:bg-ledger-tint data-[state=checked]:font-medium data-[state=checked]:text-ledger data-[disabled]:text-muted/60"
              >
                <RadixSelect.ItemText>{o.label}</RadixSelect.ItemText>
                <RadixSelect.ItemIndicator className="absolute end-2 inline-flex">
                  <Check className="size-4" aria-hidden />
                </RadixSelect.ItemIndicator>
              </RadixSelect.Item>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}
