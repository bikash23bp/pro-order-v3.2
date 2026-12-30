/** Reads mixed lead data: with or without headers, any column order. */
export type Lead = {
  phone: string; name?: string; address?: string; email?: string; birth_date?: string;
  facebook_url?: string; joined_at?: string; source?: string; note?: string; extra?: Record<string, string>;
};

const latin = (v: string) => v.replace(/[০-৯]/g, (c) => String("০১২৩৪৫৬৭৮৯".indexOf(c)));

export function leadPhone(raw: unknown): string | null {
  let t = latin(String(raw ?? "").trim());
  if (/^\d(\.\d+)?e\+?\d+$/i.test(t)) t = String(Math.round(Number(t))); // Excel 1.71E+09
  t = t.split(/[,;/|]/)[0].replace(/\.0+$/, "");
  if (/[a-z]{3,}/i.test(t)) return null;
  let d = t.replace(/\D/g, "").replace(/^(00)?88/, "");
  if (/^1[3-9]\d{8}$/.test(d)) d = `0${d}`;
  return /^01[3-9]\d{8}$/.test(d) ? d : null;
}

export function leadDate(raw: unknown): string | undefined {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const d = new Date(raw.getTime() + 12 * 3600_000); // Excel dates sit just before/after midnight
    return d.toISOString().slice(0, 10);
  }
  const t = latin(String(raw ?? "").trim());
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  let y: number, mo: number, da: number;
  if (m) [y, mo, da] = [+m[1], +m[2], +m[3]];
  else {
    m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/); // day/month/year
    if (!m) return undefined;
    [da, mo, y] = [+m[1], +m[2], +m[3]];
  }
  const d = new Date(Date.UTC(y, mo - 1, da));
  return y > 1900 && d.getUTCMonth() === mo - 1 && d.getUTCDate() === da ? d.toISOString().slice(0, 10) : undefined;
}

const HEADERS: [keyof Lead, RegExp][] = [
  ["facebook_url", /face\s*book|^fb|profile|ফেসবুক/i],
  ["email", /e-?mail|ইমেইল/i],
  ["birth_date", /birth|dob|জন্ম/i],
  ["joined_at", /join|date|যোগ|তারিখ/i],
  ["phone", /phone|mobile|contact|number|ফোন|মোবাইল|নম্বর/i],
  ["address", /address|city|district|location|ঠিকানা|জেলা/i],
  ["name", /name|নাম/i],
  ["source", /source|campaign|\bad\b|সোর্স/i],
  ["note", /note|comment|remark|মন্তব্য|নোট/i],
];

const isFacebook = (s: string) => /(facebook\.com|fb\.com|fb\.me|m\.me)\//i.test(s);
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export function leadsFromMatrix(matrix: unknown[][]): { leads: Lead[]; bad: number } {
  const rows = matrix.filter((r) => r.some((c) => String(c ?? "").trim()));
  if (!rows.length) return { leads: [], bad: 0 };
  const head = rows[0].map((c) => String(c ?? "").trim());
  const hasHeader = !head.some((c) => leadPhone(c)) && head.some((c) => HEADERS.some(([, re]) => re.test(c)));
  const columns = hasHeader ? head.map((h) => HEADERS.find(([, re]) => re.test(h))?.[0]) : [];

  const leads: Lead[] = [];
  let bad = 0;
  for (const row of rows.slice(hasHeader ? 1 : 0)) {
    const lead: any = {};
    const extra: Record<string, string> = {};
    row.forEach((cell, i) => {
      const s = String(cell ?? "").trim();
      if (!s) return;
      let key = columns[i] as keyof Lead | undefined;
      // the content wins when it is obvious
      if (isFacebook(s)) key = "facebook_url";
      else if (isEmail(s)) key = "email";
      else if (!key && leadPhone(s) && !lead.phone) key = "phone";
      else if (!key && !hasHeader) {
        if (leadDate(cell)) key = lead.joined_at ? "birth_date" : "joined_at";
        else if (!/^\d+$/.test(s)) key = !lead.name ? "name" : !lead.address ? "address" : undefined;
      }
      if (key === "phone") {
        const p = leadPhone(s);
        if (p && !lead.phone) lead.phone = p;
      } else if (key === "birth_date" || key === "joined_at") {
        const d = leadDate(cell);
        if (d) lead[key] = d;
        else extra[head[i] || `col${i + 1}`] = s;
      } else if (key && !lead[key]) lead[key] = s.slice(0, 500);
      else extra[(hasHeader && head[i]) || `col${i + 1}`] = s.slice(0, 500);
    });
    // headerless or unknown columns may still hold the phone
    if (!lead.phone) lead.phone = row.map(leadPhone).find(Boolean) ?? undefined;
    if (!lead.phone) { bad++; continue; }
    if (Object.keys(extra).length) lead.extra = extra;
    leads.push(lead);
  }
  return { leads, bad };
}

const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";

/** Text PDFs only (not scanned pictures). The reader is loaded when first needed. */
async function pdfMatrix(data: ArrayBuffer): Promise<string[][]> {
  const w = window as any;
  if (!w.pdfjsLib) {
    await new Promise<void>((ok, fail) => {
      const s = document.createElement("script");
      s.src = `${PDFJS}pdf.min.js`;
      s.onload = () => ok();
      s.onerror = () => fail(new Error("PDF রিডার লোড হয়নি, ইন্টারনেট দেখুন"));
      document.head.appendChild(s);
    });
  }
  w.pdfjsLib.GlobalWorkerOptions.workerSrc = `${PDFJS}pdf.worker.min.js`;
  const pdf = await w.pdfjsLib.getDocument({ data }).promise;
  const out: string[][] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const items = (await (await pdf.getPage(p)).getTextContent()).items as any[];
    const lines = new Map<number, any[]>();
    for (const it of items) {
      if (!it.str.trim()) continue;
      const y = Math.round(it.transform[5] / 3);
      lines.set(y, [...(lines.get(y) ?? []), it]);
    }
    for (const [, line] of [...lines].sort((a, b) => b[0] - a[0])) {
      line.sort((a, b) => a.transform[4] - b.transform[4]);
      const cells: string[] = [];
      let end = -100;
      for (const it of line) {
        if (it.transform[4] - end > 8) cells.push(it.str);
        else cells[cells.length - 1] += it.str;
        end = it.transform[4] + it.width;
      }
      out.push(cells.map((c) => c.trim()));
    }
  }
  return out;
}

export async function readLeadFile(file: File): Promise<{ leads: Lead[]; bad: number }> {
  const data = await file.arrayBuffer();
  if (/\.pdf$/i.test(file.name)) return leadsFromMatrix(await pdfMatrix(data));
  const XLSX = await import("xlsx");
  const book = /\.csv$/i.test(file.name)
    ? XLSX.read(new TextDecoder("utf-8").decode(data), { type: "string", raw: true })
    : XLSX.read(data, { cellDates: true });
  const all = { leads: [] as Lead[], bad: 0 };
  for (const name of book.SheetNames) {
    const part = leadsFromMatrix(XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: true, defval: "" }) as unknown[][]);
    all.leads.push(...part.leads);
    all.bad += part.bad;
  }
  return all;
}

// ---------------------------------------------------------------- demo files
const DEMO = [
  ["Name", "Phone", "Address", "Email", "Birth Date", "Facebook", "Join Date"],
  ["Rahim Uddin", "01711000001", "Mirpur, Dhaka", "rahim@example.com", "1990-05-12", "https://facebook.com/rahim", "2026-01-15"],
  ["Karima Begum", "01811000002", "Sylhet", "", "", "", ""],
];

function save(name: string, blob: Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

export function demoPdf(): string {
  const text = DEMO.map((r, i) => [r[0], r[1], r[2]].map((c, j) =>
    `BT /F1 11 Tf ${[40, 220, 360][j]} ${760 - i * 20} Td (${c.replace(/[()\\]/g, "")}) Tj ET`).join("\n")).join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const at: number[] = [];
  objs.forEach((o, i) => { at.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  return `${pdf}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
}

export async function downloadDemo(kind: "csv" | "xlsx" | "pdf") {
  if (kind === "pdf") return save("lead-demo.pdf", new Blob([demoPdf()], { type: "application/pdf" }));
  if (kind === "csv") {
    const csv = DEMO.map((r) => r.map((c) => `"${c}"`).join(",")).join("\r\n");
    return save("lead-demo.csv", new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
  }
  const XLSX = await import("xlsx");
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(DEMO), "Leads");
  const bytes = XLSX.write(book, { type: "array", bookType: "xlsx" });
  save("lead-demo.xlsx", new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
}
