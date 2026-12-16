import { useMemo } from 'react';
import { AlertTriangle, ChartNoAxesCombined, ShieldCheck } from 'lucide-react';
import { currency, n, useGet } from '../api';
import { AllocationChart, ErrorText, Panel, Table } from '../ui';
import { PageHeading, Skeleton, StatCard } from '../components/MarketUI';
export default function Risk() {
    const query = useGet('/risk/portfolio', 30000);
    const data = query.data;
    const holdings = data?.holdings ?? [];
    const byMarket = useMemo(() => ({
        IN: data?.sectors?.filter((item) => item.market === 'IN').map((item) => ({ name: item.sector, value: item.value })) ?? [],
        US: data?.sectors?.filter((item) => item.market === 'US').map((item) => ({ name: item.sector, value: item.value })) ?? [],
    }), [data]);
    return <>
    <PageHeading eyebrow="PORTFOLIO EXPOSURE · OBSERVED HISTORY" title="Risk analyzer" description="Review concentration, sector mix, and recorded drawdown for each virtual account."/>
    {query.isPending ? <div className="stat-grid"><Skeleton rows={4}/></div> : data && <>
      <div className="stat-grid compact-stats">
        <StatCard label="Diversification view" value={data.diversification} note={`${data.holdings.length} open holdings across both accounts`} icon={<ShieldCheck size={17}/>}/>
        <StatCard label="Largest holding" value={data.topHolding ? `${data.topHolding.symbol} · ${data.topHolding.market}` : 'No holdings'} note={data.topHolding ? `${n(data.topHolding.weight, 1)}% of that market’s holdings` : 'Add a paper holding to build a risk view'} icon={<AlertTriangle size={17}/>}/>
        <StatCard label="Recorded maximum drawdown" value={`${n(data.maxDrawdown, 2)}%`} note="Based on saved five-minute account snapshots" icon={<ChartNoAxesCombined size={17}/>}/>
        <StatCard label="Concentration index" value={n(data.concentrationIndex, 3)} note="Higher values mean exposure is concentrated" icon={<AlertTriangle size={17}/>}/>
      </div>
      <div className="risk-accounts">
        {['IN', 'US'].map((market) => {
                const account = data.accounts.find((item) => item.market === market);
                return <Panel key={market} title={market === 'IN' ? 'India account · INR' : 'United States account · USD'} extra={<span className="market-chip">{account?.holdings?.length ?? 0} holdings</span>}>
            <AllocationChart items={byMarket[market]} currency={market === 'IN' ? 'INR' : 'USD'}/>
            <div className="risk-account-foot"><span>Virtual cash <b>{currency(account?.cash ?? (market === 'IN' ? 1000000 : 100000), market === 'IN' ? 'INR' : 'USD')}</b></span><span>Equity <b>{currency(account?.totalValue ?? (market === 'IN' ? 1000000 : 100000), market === 'IN' ? 'INR' : 'USD')}</b></span></div>
          </Panel>;
            })}
      </div>
      <Panel title="Position concentration" extra={<span className="muted-label">Current market value by holding</span>}>
        <Table head={['Stock', 'Market', 'Sector', 'Market value', 'Share of invested holdings']} empty="There are no open paper positions to assess." rows={holdings.slice().sort((a, b) => b.weight - a.weight).map((holding) => [<b>{holding.symbol}</b>, holding.market, holding.sector, currency(holding.value, holding.currency), <div className="risk-meter"><i style={{ width: `${Math.min(100, holding.weight)}%` }}/><span>{n(holding.weight, 1)}%</span></div>])}/>
      </Panel>
      <Panel title="How to read this view" className="methodology-panel"><div className="methodology-grid"><div><b>Sector exposure</b><p>Uses each holding’s current market value and groups it by the supported company sector. INR and USD accounts remain separate.</p></div><div><b>Concentration</b><p>The Herfindahl index adds squared holding weights. It approaches 1 when a single stock dominates the invested holdings.</p></div><div><b>Maximum drawdown</b><p>Calculated from the account-value snapshots recorded after the account is opened. Early results are limited until more history accumulates.</p></div></div><p className="footnote">{data.methodology}</p></Panel>
    </>}
    <ErrorText error={query.error}/>
  </>;
}
