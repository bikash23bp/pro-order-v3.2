// বাতিল/রিটার্ন বাদে অর্ডার সংখ্যা অনুযায়ী
export function customerTier(orders: number): string | null {
  if (orders <= 0) return null;
  return ["New", "Repeat", "VIP", "Silver", "Gold"][orders - 1] ?? "Premium";
}
