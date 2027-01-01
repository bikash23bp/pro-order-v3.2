/**
 * Shows dates across the OMS in Bangla (২৫ জুন ২০২৬). Display only:
 * the database and the values sent to it are not touched.
 * To switch back to English, remove the import of this file from routes/__root.tsx.
 */
const MONTHS = ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"];

// Bangladesh is always UTC+6, whatever the clock zone of the device says.
const dhaka = (d: Date) => new Date(d.getTime() + 6 * 3600_000);

const bn = (value: string | number) => String(value).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);

export const banglaDate = (date: Date) => {
  const d = dhaka(date);
  return `${bn(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${bn(d.getUTCFullYear())}`;
};

export const banglaTime = (date: Date) => {
  const d = dhaka(date);
  return `${bn(d.getUTCHours() % 12 || 12)}:${bn(String(d.getUTCMinutes()).padStart(2, "0"))} ${d.getUTCHours() < 12 ? "AM" : "PM"}`;
};

type Method = "toLocaleDateString" | "toLocaleTimeString" | "toLocaleString";

function patch(method: Method, format: (d: Date, o?: Intl.DateTimeFormatOptions) => string) {
  const original = Date.prototype[method];
  Date.prototype[method] = function (this: Date, locales?: any, options?: Intl.DateTimeFormatOptions) {
    // Only plain display calls. Anything asking for another locale or a time zone is left alone.
    const plain = locales === undefined || locales === "en-US" || (Array.isArray(locales) && !locales.length);
    if (options?.timeZone || Number.isNaN(this.getTime())) return original.call(this, locales, options);
    if (!plain) return original.call(this, locales, { ...options, timeZone: "Asia/Dhaka" });
    return format(this, options);
  };
}

if (typeof window !== "undefined") {
  patch("toLocaleDateString", (d) => banglaDate(d));
  patch("toLocaleTimeString", (d) => banglaTime(d));
  patch("toLocaleString", (d, o) =>
    o && !o.hour && !o.timeStyle ? banglaDate(d) : `${banglaDate(d)}, ${banglaTime(d)}`,
  );
}
