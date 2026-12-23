/**
 * Removes rows from telesales for good (their call history goes with them).
 * Rows that have an order are never deleted, so order counts stay correct.
 * @param owner only delete while still held by this staff (null = held by nobody)
 */
export async function removeAssignments(admin: any, ids: string[], owner?: string | null): Promise<number> {
  let q = admin.from("telesales_assignments").delete().in("id", ids).is("order_id", null);
  if (owner === null) q = q.is("assigned_to", null);
  else if (owner) q = q.eq("assigned_to", owner);
  const { data, error } = await q.select("id");
  if (error) throw new Error(error.message);
  return data?.length ?? 0;
}
