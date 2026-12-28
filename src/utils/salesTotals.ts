import type { Opportunity } from '@/types/opportunity';

type Deal = Pick<Opportunity, 'totalValue' | 'status' | 'probability' | 'stage'>;

export function salesTotals(deals: Deal[]) {
  let totalRevenue = 0, wonCount = 0, pipelineValue = 0, upside = 0, strongUpside = 0, weighted = 0;
  for (const deal of deals) {
    const value = deal.totalValue;
    if (deal.status === 'won') {
      totalRevenue += value;
      wonCount++;
    } else if (deal.status === 'open') {
      pipelineValue += value;
      if (deal.stage === 'proposal') upside += value;
      if (deal.stage === 'negotiation') strongUpside += value;
      weighted += value * Math.max(0, Math.min(100, deal.probability)) / 100;
    }
  }
  return {totalRevenue, pipelineValue, upside, strongUpside, forecast: totalRevenue + weighted,
    avgDealSize: wonCount ? totalRevenue / wonCount : 0};
}
