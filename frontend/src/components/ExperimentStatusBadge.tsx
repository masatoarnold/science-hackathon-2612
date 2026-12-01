import { Badge } from "@/components/ui/badge";
import { statusLabels, type RunStatus } from "@/lib/simulation-api";

export function ExperimentStatusBadge({ status }: { status: RunStatus }) {
  return (
    <Badge
      variant={
        status === "failed"
          ? "destructive"
          : status === "completed"
            ? "default"
            : status === "queued" || status === "cancelled"
              ? "outline"
              : "secondary"
      }
    >
      {statusLabels[status]}
    </Badge>
  );
}
