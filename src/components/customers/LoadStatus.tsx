import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export function LoadStatus({ loaded, total, loading, complete, error, onRetry }: {
  loaded: number; total: number; loading: boolean; complete: boolean; error: string | null; onRetry: () => void;
}) {
  if (error) {
    return (
      <div className="flex items-center gap-2 text-sm text-destructive">
        সব কাস্টমার লোড হয়নি: {error}
        <Button size="sm" variant="outline" onClick={onRetry}>আবার চেষ্টা করুন</Button>
      </div>
    );
  }
  if (!complete && loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        কাস্টমার লোড হচ্ছে… {loaded}{total ? ` / ${total}` : ""}
      </div>
    );
  }
  return <div className="text-sm text-muted-foreground">মোট {loaded} জন কাস্টমার লোড হয়েছে</div>;
}
