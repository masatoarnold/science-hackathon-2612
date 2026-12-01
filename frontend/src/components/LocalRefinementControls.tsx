import { useId, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ChallengeDesign, DesignConfiguration } from "@/lib/challenge-design";
import {
  DEFAULT_REFINEMENT_PARAMETERS,
  planRefinement,
  refinementParameters,
  type RefinementMethod,
} from "../lib/local-refinement";

const methods = [
  {
    value: "coordinate",
    label: "Coordinate search",
    description: "Vary one parameter at a time · up to 6 runs",
  },
  {
    value: "grid",
    label: "Local grid",
    description: "Combine lower, central, and upper values · up to 26 runs",
  },
] as const;

export function LocalRefinementControls({
  design,
  configuration,
  existing,
  comparable,
  ready,
  pending,
  onSubmit,
}: {
  design: ChallengeDesign;
  configuration: DesignConfiguration;
  existing: ReadonlySet<string>;
  comparable: boolean;
  ready: boolean;
  pending: boolean;
  onSubmit: (designs: ChallengeDesign[]) => void;
}) {
  const id = useId();
  const parameters = useMemo(
    () => refinementParameters(design, configuration),
    [design, configuration],
  );
  const [method, setMethod] = useState<RefinementMethod>("coordinate");
  const [step, setStep] = useState("5");
  const [selected, setSelected] = useState<string[]>(() =>
    DEFAULT_REFINEMENT_PARAMETERS.map((id) =>
      parameters.some((parameter) => parameter.id === id) ? id : "fixed",
    ),
  );
  const groups = Map.groupBy(parameters, (parameter) => parameter.group);
  const { plan, error } = useMemo(() => {
    try {
      const axes = parameters.filter((parameter) => selected.some((id) => id === parameter.id));
      return { plan: planRefinement(design, axes, method, Number(step), configuration, existing) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Planning failed." };
    }
  }, [configuration, design, existing, method, parameters, selected, step]);
  const count = plan?.designs.length ?? 0;

  return (
    <details className="rounded-lg border bg-muted/30 p-4">
      <summary className="cursor-pointer text-sm font-semibold">Local refinement</summary>
      <form
        className="mt-4 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready && !pending && plan?.designs.length) onSubmit(plan.designs);
        }}
      >
        {!comparable && (
          <p className="text-xs text-muted-foreground">
            The baseline ρ̄R is provisional. Comparability checks are incomplete.
          </p>
        )}
        <RadioGroup
          aria-label="Search method"
          value={method}
          disabled={pending}
          onValueChange={(value) => setMethod(value as RefinementMethod)}
        >
          {methods.map(({ value, label, description }) => (
            <div key={value} className="flex items-start gap-2">
              <RadioGroupItem id={`${id}-${value}`} value={value} className="mt-0.5" />
              <div className="space-y-1">
                <Label htmlFor={`${id}-${value}`}>{label}</Label>
                <p className="text-xs text-muted-foreground">{description}</p>
              </div>
            </div>
          ))}
        </RadioGroup>
        <fieldset className="min-w-0 space-y-2">
          <legend className="text-sm font-medium">Parameters</legend>
          {selected.map((value, index) => (
            <Select
              key={index}
              value={value}
              disabled={pending}
              onValueChange={(choice) =>
                setSelected((current) => current.map((id, slot) => (slot === index ? choice : id)))
              }
            >
              <SelectTrigger aria-label={`Parameter ${index + 1}`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="fixed">No additional parameter</SelectItem>
                {[...groups].map(([group, options]) => (
                  <SelectGroup key={group}>
                    <SelectLabel>{group}</SelectLabel>
                    {options.map((option) => (
                      <SelectItem
                        key={option.id}
                        value={option.id}
                        disabled={option.id !== value && selected.some((id) => id === option.id)}
                      >
                        {option.label} ·{" "}
                        {option.value.toLocaleString("en-US", { maximumSignificantDigits: 6 })}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          ))}
        </fieldset>
        <div className="space-y-2">
          <Label htmlFor={`${id}-step`}>Step size (± % of baseline)</Label>
          <Input
            id={`${id}-step`}
            type="number"
            min="0"
            max="100"
            step="any"
            value={step}
            required
            disabled={pending}
            onChange={(event) => setStep(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Steps are clipped to the input limits. Integer parameters change by at least 1. Changing
            the pulse duration preserves pulse energy.
          </p>
        </div>
        <p role="status" className="text-xs text-muted-foreground">
          {error || `${count} new ${count === 1 ? "simulation" : "simulations"} planned.`}
          {!!plan?.repeated && ` ${plan.repeated} already queued or simulated.`}
          {!!plan?.invalid && ` Invalid points skipped (${plan.invalid}). ${plan.invalidReason}`}
        </p>
        <Button type="submit" size="sm" disabled={!ready || pending || count === 0}>
          Start refinement
        </Button>
      </form>
    </details>
  );
}
