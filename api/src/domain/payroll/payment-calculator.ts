export function allocatePayment(amount: bigint, balances: { id: string; outstanding: bigint }[]) {
  let remaining = amount;
  const allocations: { id: string; amount: bigint }[] = [];
  for (const balance of balances) {
    if (remaining === 0n) break;
    if (balance.outstanding <= 0n) continue;
    const allocated = balance.outstanding < remaining ? balance.outstanding : remaining;
    allocations.push({ id: balance.id, amount: allocated });
    remaining -= allocated;
  }
  return { allocations, unallocated: remaining };
}

export function paymentBalance(payable: bigint, allocated: bigint) {
  const outstanding = payable - allocated;
  const status = outstanding <= 0n ? 'Paid' : allocated === 0n ? 'Unpaid' : 'Partially paid';
  return { outstanding, status };
}
