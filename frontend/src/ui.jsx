import { ColorType, createChart, CandlestickSeries } from 'lightweight-charts';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useEffect, useRef } from 'react';
export function Panel({ title, extra, children, className = '' }) {
    return <section className={`panel ${className}`}>{(title || extra) && <header>{title && <h2>{title}</h2>}{extra}</header>}{children}</section>;
}
export function Table({ head, rows, empty }) {
    if (!rows.length)
        return <div className="empty-state"><span className="empty-icon">◌</span><p>{empty}</p></div>;
    return <div className="scroll"><table><thead><tr>{head.map((label) => <th key={label}>{label}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table></div>;
}
export const ErrorText = ({ error }) => error ? <div className="error-box" role="alert">{error.message}</div> : null;
export function PriceChart({ candles, viewKey, liveTick, period, candleInterval }) {
    const box = useRef(null);
    const barsRef = useRef(null);
    const chartRef = useRef(null);
    const lastBarRef = useRef(null);
    const lastDayVolumeRef = useRef(null);
    useEffect(() => {
        if (!box.current || !candles.length)
            return;
        const chart = createChart(box.current, {
            autoSize: true,
            layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#80929b', fontFamily: 'Inter, sans-serif', fontSize: 11 },
            grid: { vertLines: { color: '#1c2b34' }, horzLines: { color: '#1c2b34' } },
            timeScale: { timeVisible: true, borderColor: '#263943' }, rightPriceScale: { borderColor: '#263943' },
            crosshair: { vertLine: { color: '#54656d', labelBackgroundColor: '#19333a' }, horzLine: { color: '#54656d', labelBackgroundColor: '#19333a' } },
        });
        const bars = chart.addSeries(CandlestickSeries, { upColor: '#20bd86', downColor: '#e3656c', wickUpColor: '#20bd86', wickDownColor: '#e3656c', borderVisible: false });
        bars.setData(candles.map((candle) => ({ ...candle, time: candle.time })));
        barsRef.current = bars;
        chartRef.current = chart;
        lastBarRef.current = candles.at(-1) ?? null;
        lastDayVolumeRef.current = null;
        chart.timeScale().fitContent();
        return () => {
            barsRef.current = null;
            chartRef.current = null;
            lastBarRef.current = null;
            lastDayVolumeRef.current = null;
            chart.remove();
        };
    }, [candles, viewKey]);

    useEffect(() => {
        if (!barsRef.current || !liveTick || !Number.isFinite(Number(liveTick.price))) return;
        const timestamp = Number(liveTick.timestamp);
        const price = Number(liveTick.price);
        if (!Number.isFinite(timestamp) || price <= 0) return;

        const interval = ['1D', '1W'].includes(period) && candleInterval === '15m' ? 900 : period === '1D' ? 300 : period === '1W' ? 1_800 : period === '5Y' ? 604_800 : 86_400;
        let time = Math.floor(timestamp / interval) * interval;
        const previous = lastBarRef.current;
        if (previous && interval === 86_400) {
            const tickDay = new Date(timestamp * 1_000).toISOString().slice(0, 10);
            const previousDay = new Date(previous.time * 1_000).toISOString().slice(0, 10);
            if (tickDay === previousDay) time = previous.time;
        } else if (previous && interval === 604_800) {
            const weekStart = (value) => {
                const date = new Date(value * 1_000);
                const offset = (date.getUTCDay() + 6) % 7;
                date.setUTCDate(date.getUTCDate() - offset);
                date.setUTCHours(0, 0, 0, 0);
                return Math.floor(date.getTime() / 1_000);
            };
            if (weekStart(timestamp) === weekStart(previous.time)) time = previous.time;
            else time = weekStart(timestamp);
        }
        if (previous && time < previous.time) return;

        const sameBar = previous?.time === time;
        const totalVolume = liveTick.dayVolume == null ? null : Number(liveTick.dayVolume);
        const volumeDelta = Number.isFinite(totalVolume)
            ? Math.max(0, totalVolume - (lastDayVolumeRef.current ?? totalVolume))
            : 0;
        if (Number.isFinite(totalVolume)) lastDayVolumeRef.current = totalVolume;
        const candle = {
            time,
            open: sameBar ? previous.open : previous?.close ?? price,
            high: Math.max(sameBar ? previous.high : previous?.close ?? price, price),
            low: Math.min(sameBar ? previous.low : previous?.close ?? price, price),
            close: price,
            volume: (sameBar ? Number(previous.volume ?? 0) : 0) + volumeDelta,
        };
        barsRef.current.update(candle);
        lastBarRef.current = candle;
        chartRef.current?.timeScale().scrollToRealTime();
    }, [liveTick, period, candleInterval, candles.length]);

    if (!candles.length)
        return <div className="chart chart-empty">Historical chart will appear when market data is available.</div>;
    return <div className="chart" ref={box}/>;
}
export function VolumeChart({ candles }) {
    if (!candles.length)
        return null;
    const data = candles.slice(-35).map((candle) => ({ time: new Date(candle.time * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), volume: candle.volume ?? 0 }));
    return <div className="volume-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={data}>
    <XAxis dataKey="time" tick={{ fill: '#80929b', fontSize: 10 }} tickLine={false} axisLine={false} minTickGap={36}/>
    <Tooltip contentStyle={{ background: '#102029', border: '1px solid #2a4049', borderRadius: 8, color: '#f3f7f8' }}/>
    <Bar dataKey="volume" fill="#4b8f94" radius={[3, 3, 0, 0]}/>
  </BarChart></ResponsiveContainer></div>;
}
export function PerformanceChart({ points, currency: moneyCode = 'USD' }) {
    if (!points?.length)
        return <div className="chart-empty">Your performance line will build as you record paper trades.</div>;
    const data = points.map((point) => ({ time: new Date(point.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), value: point.value, currency: moneyCode }));
    return <div className="performance-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={data}>
    <CartesianGrid stroke="#1c2b34" vertical={false}/>
    <XAxis dataKey="time" tick={{ fill: '#80929b', fontSize: 10 }} tickLine={false} axisLine={false} minTickGap={34}/>
    <YAxis width={54} tick={{ fill: '#80929b', fontSize: 10 }} tickLine={false} axisLine={false} tickFormatter={(value) => `${moneyCode === 'INR' ? '₹' : '$'}${Number(value).toLocaleString('en-US', { notation: 'compact' })}`}/>
    <Tooltip contentStyle={{ background: '#102029', border: '1px solid #2a4049', borderRadius: 8, color: '#f3f7f8' }}/>
    <Line type="monotone" dataKey="value" stroke="#48c7b1" strokeWidth={2} dot={false} activeDot={{ r: 4 }}/>
  </LineChart></ResponsiveContainer></div>;
}
export function AllocationChart({ items, currency: moneyCode = 'USD' }) {
    const palette = ['#3bc7a4', '#5b8def', '#a17fe0', '#e8b35c', '#e36d78', '#55a7b5', '#a5c86a'];
    if (!items.length)
        return <div className="chart-empty">Add a paper holding to see allocation.</div>;
    return <div className="allocation-wrap"><div className="allocation-chart"><ResponsiveContainer width="100%" height="100%"><PieChart>
    <Pie data={items} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="88%" paddingAngle={3} stroke="none">
      {items.map((item, index) => <Cell key={item.name} fill={palette[index % palette.length]}/>)}
    </Pie><Tooltip formatter={(value) => `${moneyCode === 'INR' ? '₹' : '$'}${Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 })}`} contentStyle={{ background: '#102029', border: '1px solid #2a4049', borderRadius: 8, color: '#f3f7f8' }}/>
  </PieChart></ResponsiveContainer></div><div className="allocation-legend">{items.map((item, index) => <div key={item.name}><span style={{ background: palette[index % palette.length] }}/><b>{item.name}</b><strong>{((item.value / items.reduce((sum, row) => sum + row.value, 0)) * 100).toFixed(1)}%</strong></div>)}</div></div>;
}
export function MiniSparkline({ values, positive = true }) {
    if (values.length < 2)
        return <span className="spark-empty"/>;
    const low = Math.min(...values), high = Math.max(...values), range = high - low || 1;
    const points = values.map((value, index) => `${(index / (values.length - 1)) * 72},${27 - ((value - low) / range) * 23}`).join(' ');
    return <svg className={`sparkline ${positive ? 'spark-up' : 'spark-down'}`} viewBox="0 0 72 30" preserveAspectRatio="none" aria-hidden="true"><polyline points={points}/></svg>;
}
