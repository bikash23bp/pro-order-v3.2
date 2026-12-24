/**
 * Insert new customers without losing a whole batch because of one duplicate phone.
 * A failing batch is split in half until only the duplicate row itself is left out
 * (it already exists, so the lookup that follows finds it).
 * Returns the number of rows actually inserted.
 */
export async function insertCustomersSafely(
  supabase: { from: (table: string) => any },
  rows: Array<Record<string, unknown>>,
): Promise<number> {
  const put = async (part: Array<Record<string, unknown>>): Promise<number> => {
    const { data, error } = await supabase.from("imported_customers").insert(part).select("id");
    if (!error) return data?.length ?? part.length;
    if (!/duplicate key/i.test(error.message)) throw new Error(error.message);
    if (part.length === 1) return 0;
    const half = Math.ceil(part.length / 2);
    return (await put(part.slice(0, half))) + (await put(part.slice(half)));
  };
  let inserted = 0;
  for (let i = 0; i < rows.length; i += 200) inserted += await put(rows.slice(i, i + 200));
  return inserted;
}
