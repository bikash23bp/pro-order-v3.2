/** Request and reply rules of the Automas SMS gateway (api.automas.com.bd/smsapiv3). */
export const AUTOMAS_SEND_URL = "https://api.automas.com.bd/smsapiv3";
export const isAutomas = (url: string) => /(^|\/\/|\.)automas\.com\.bd/i.test(url);

export function automasParams(apiKey: string, sender: string, phone: string, message: string): Record<string, string> {
  let digits = phone.replace(/\D/g, "");
  if (/^1[3-9]\d{8}$/.test(digits)) digits = `0${digits}`;
  if (/^01[3-9]\d{8}$/.test(digits)) digits = `88${digits}`;
  const unicode = /[^\x00-\x7F]/.test(message); // Bangla etc.
  return {
    apikey: apiKey.trim(),
    sender: sender.trim(),
    msisdn: digits,
    smstext: message,
    ...(unicode ? { smsformat: "8" } : {}),
    ...(message.length > (unicode ? 70 : 160) ? { type: "long" } : {}),
  };
}

const CODES: Record<string, string> = {
  "101": "মেসেজের দৈর্ঘ্য ঠিক নেই", "102": "Sender ID অনুমোদিত নয়", "103": "Authentication Failed",
  "104": "ইউজার ঠিক নেই", "105": "ফোন নম্বর ঠিক নেই", "106": "API Key ভুল", "107": "অ্যাকাউন্ট সাসপেন্ড",
  "108": "এই IP অনুমোদিত নয় (Automas প্যানেলে IP সীমা বন্ধ করুন)", "109": "API ব্যবহারের অনুমতি নেই",
  "110": "নম্বরে DND চালু", "111": "মেসেজে স্প্যাম শব্দ", "1000": "ব্যালেন্স নেই",
  "2300": "রুট সমস্যা", "2400": "রুট অনুমোদিত নয়", "3300": "গেটওয়ের সিস্টেম এরর",
};

/** The gateway answers HTTP 200 even when it refuses, so the status inside decides. */
export function checkAutomasReply(reply: unknown): void {
  const list = (reply as { response?: { status?: unknown }[] } | null)?.response;
  if (Array.isArray(list) && list.length && list.every((r) => String(r.status) === "0")) return;
  const code = String(Array.isArray(list) ? list.find((r) => String(r.status) !== "0")?.status ?? "" : (reply as any)?.status ?? reply);
  throw new Error(`Gateway 4xx: ${CODES[code] ?? "SMS যায়নি"} (${typeof reply === "string" ? reply.slice(0, 120) : JSON.stringify(reply).slice(0, 120)})`);
}
