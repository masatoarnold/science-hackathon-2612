import type { ReactNode, Ref } from "react";
import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export function WorkspacePane({
  dashboard,
  id,
  labelledBy,
  title,
  description,
  open,
  disabled = false,
  onToggle,
  toggleRef,
  children,
}: {
  dashboard: boolean;
  id: string;
  labelledBy: string;
  title: string;
  description: string;
  open: boolean;
  disabled?: boolean;
  onToggle: () => void;
  toggleRef: Ref<HTMLButtonElement>;
  children: ReactNode;
}) {
  if (!dashboard) {
    return (
      <section
        id={id}
        aria-labelledby={labelledBy}
        hidden={!open}
        className="min-w-0 xl:sticky xl:top-4"
      >
        {children}
      </section>
    );
  }

  return (
    <section aria-labelledby={`${id}-toggle`} className="min-w-0">
      <Card className="gap-0 py-0">
        <h2>
          <Button
            ref={toggleRef}
            id={`${id}-toggle`}
            type="button"
            variant="ghost"
            className="h-auto w-full justify-between whitespace-normal rounded-xl px-6 py-5 text-left has-[>svg]:px-6"
            aria-expanded={open}
            aria-controls={id}
            disabled={disabled}
            onClick={onToggle}
          >
            <span className="space-y-1">
              <span className="block font-semibold">{title}</span>
              <span className="block text-xs font-normal text-muted-foreground">{description}</span>
            </span>
            <ChevronDown aria-hidden="true" className={open ? "rotate-180" : ""} />
          </Button>
        </h2>
        {/* Keep the form mounted so folding never discards an unfinished draft. */}
        <div
          id={id}
          hidden={!open}
          className="border-t [&>[data-slot=card]]:border-0 [&>[data-slot=card]]:shadow-none"
        >
          {children}
        </div>
      </Card>
    </section>
  );
}
