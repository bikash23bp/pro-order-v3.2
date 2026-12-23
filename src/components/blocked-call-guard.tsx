import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getBlockedPhoneKeys } from "@/lib/blocked-phones.functions";

/**
 * Hides every Call button of a blocked number, on all pages, until it is unblocked.
 * Links that show the number itself stay visible but cannot be clicked.
 */
export function BlockedCallGuard() {
  const fn = useServerFn(getBlockedPhoneKeys);
  const { data } = useQuery({
    queryKey: ["blocked-phone-keys"],
    queryFn: () => fn(),
    refetchInterval: 30_000,
  });
  if (!data?.length) return null;
  const css = data
    .map((k) => {
      const link = `a[href^="tel:"][href$="${k}"]`;
      return `${link}:not([data-phone-text]){display:none!important}${link}[data-phone-text]{pointer-events:none}`;
    })
    .join("");
  return <style>{css}</style>;
}
