import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function CustomerPager({ page, totalPages, onChange }: {
  page: number; totalPages: number; onChange: (page: number) => void;
}) {
  const [text, setText] = useState(String(page));
  useEffect(() => setText(String(page)), [page]);

  const go = (n: number) => onChange(Math.min(totalPages, Math.max(1, n)));
  const submit = () => {
    const n = parseInt(text, 10);
    if (Number.isNaN(n)) { setText(String(page)); return; }
    go(n);
    setText(String(Math.min(totalPages, Math.max(1, n))));
  };
  const first = page <= 1;
  const last = page >= totalPages;

  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button size="sm" variant="outline" title="প্রথম পেইজ" onClick={() => go(1)} disabled={first}><ChevronsLeft className="h-4 w-4" /></Button>
      <Button size="sm" variant="outline" title="২ পেইজ পিছনে" onClick={() => go(page - 2)} disabled={first}>-2</Button>
      <Button size="sm" variant="outline" title="আগের পেইজ" onClick={() => go(page - 1)} disabled={first}><ChevronLeft className="h-4 w-4" /></Button>
      <span className="text-xs text-muted-foreground">Page</span>
      <Input
        className="h-8 w-16 text-center"
        inputMode="numeric"
        aria-label="Page number"
        value={text}
        onChange={(e) => setText(e.target.value.replace(/\D/g, ""))}
        onKeyDown={(e) => { if (e.key === "Enter") submit(); }}
      />
      <span className="text-xs text-muted-foreground">of {totalPages}</span>
      <Button size="sm" variant="secondary" onClick={submit}>Go</Button>
      <Button size="sm" variant="outline" title="পরের পেইজ" onClick={() => go(page + 1)} disabled={last}><ChevronRight className="h-4 w-4" /></Button>
      <Button size="sm" variant="outline" title="২ পেইজ সামনে" onClick={() => go(page + 2)} disabled={last}>+2</Button>
      <Button size="sm" variant="outline" title="শেষ পেইজ" onClick={() => go(totalPages)} disabled={last}><ChevronsRight className="h-4 w-4" /></Button>
    </div>
  );
}
