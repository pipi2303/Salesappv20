import type { Prisma } from '@prisma/client';

export const quoteDetails = {
  items: true,
  discountApproval: { select: {
    status:true, requestNumber:true, opportunityId:true, finalPrice:true, validUntil:true, conditions:true
  } }
} as const;
export type DetailedQuote = Prisma.QuotationGetPayload<{include:typeof quoteDetails}>;
export class QuoteConflict extends Error {}

export function maxDiscount(items: {discountPercent:unknown}[], additional:unknown) {
  // Basis points avoid rounding a combined discount down across a policy boundary.
  const line = Math.max(0,...items.map(i=>Math.round(Number(i.discountPercent)*100)));
  return (100000000-(10000-line)*(10000-Math.round(Number(additional)*100)))/1000000;
}

export function quoteView(q:DetailedQuote) {
  const peak = maxDiscount(q.items,q.additionalDiscountPercent);
  const approval = q.discountApproval;
  const expired = !!approval?.validUntil && approval.validUntil.toISOString().slice(0,10) <
    new Date(Date.now()+7*3600000).toISOString().slice(0,10);
  const cleared = approval?.status==='APPROVED' && !!q.opportunityId &&
    approval.opportunityId===q.opportunityId && approval.finalPrice.equals(q.totalAmount) && !expired;
  return {...q, peakDiscount:peak, discountBlocked:peak>10 && !cleared, approvalExpired:expired};
}

// Allocate residual cents to the largest line, so product and aggregate reporting agree.
export function netProducts(q:DetailedQuote) {
  const net = Math.round(Number(q.totalAmount)*100);
  const lines = q.items.map(i=>Math.round(Number(i.lineTotal)*100));
  const sum = lines.reduce((a,b)=>a+b,0);
  if(!sum && net) throw new QuoteConflict('Rincian harga penawaran tidak lengkap.');
  const amounts = lines.map(v=>sum ? Math.round(v/sum*net) : 0);
  if(lines.length) amounts[lines.indexOf(Math.max(...lines))]+=net-amounts.reduce((a,b)=>a+b,0);
  return q.items.map((i,k)=>({
    productId:i.productId, productName:i.productName, quantity:i.quantity,
    unitPrice:Math.round(amounts[k]/i.quantity)/100, totalPrice:amounts[k]/100
  }));
}
