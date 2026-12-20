// Small dependency-free SVG charts that follow the portal's light and dark colours.
const PALETTE = ['#7141df', '#2bb39a', '#e4a75e', '#4f8fd6', '#d9577a', '#8a94a8'];
const trim = (text, length = 12) => (String(text).length > length ? `${String(text).slice(0, length - 1)}…` : String(text));

export function BarChart({ data, height = 190, color = PALETTE[0] }) {
  const max = Math.max(1, ...data.map((item) => item.value));
  const width = Math.max(260, data.length * 54);
  const base = height - 34;
  const step = width / Math.max(1, data.length);
  if (!data.length) return <p className="chart-empty">No data yet.</p>;
  return <div className="chart-scroll"><svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Bar chart" style={{ minWidth: width }}>
    <line x1="0" x2={width} y1={base} y2={base} className="chart-axis" />
    {data.map((item, index) => {
      const barHeight = (item.value / max) * (base - 22);
      const x = index * step + step * 0.2;
      return <g key={item.label}><rect x={x} y={base - barHeight} width={step * 0.6} height={Math.max(barHeight, item.value ? 2 : 0)} rx="4" fill={color}><title>{`${item.label}: ${item.value}`}</title></rect>
        <text x={x + step * 0.3} y={base - barHeight - 5} textAnchor="middle" className="chart-value">{item.value}</text>
        <text x={x + step * 0.3} y={height - 14} textAnchor="middle" className="chart-label">{trim(item.label)}</text></g>;
    })}
  </svg></div>;
}

export function LineChart({ data, height = 190, color = PALETTE[0] }) {
  const max = Math.max(1, ...data.map((item) => item.value));
  const width = 560;
  const left = 26;
  const base = height - 30;
  const step = (width - left - 10) / Math.max(1, data.length - 1);
  const points = data.map((item, index) => [left + index * step, base - (item.value / max) * (base - 18)]);
  return <div className="chart-scroll"><svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Line chart" style={{ minWidth: 420 }}>
    <line x1={left} x2={width} y1={base} y2={base} className="chart-axis" />
    <text x="0" y="14" className="chart-label">{max}</text>
    <polyline points={points.map((point) => point.join(',')).join(' ')} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
    {points.map(([x, y], index) => <g key={data[index].label}><circle cx={x} cy={y} r="3.5" fill={color}><title>{`${data[index].label}: ${data[index].value}`}</title></circle>
      {index % 2 === 0 && <text x={x} y={height - 10} textAnchor="middle" className="chart-label">{data[index].label}</text>}</g>)}
  </svg></div>;
}

export function DonutChart({ data, size = 160 }) {
  const total = data.reduce((sum, item) => sum + item.value, 0);
  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return <div className="donut-wrap"><svg viewBox="0 0 160 160" width={size} height={size} role="img" aria-label="Donut chart">
    <circle cx="80" cy="80" r={radius} fill="none" className="donut-track" strokeWidth="22" />
    {total > 0 && data.map((item, index) => {
      const length = (item.value / total) * circumference;
      const circle = <circle key={item.label} cx="80" cy="80" r={radius} fill="none" stroke={PALETTE[index % PALETTE.length]} strokeWidth="22" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-offset} transform="rotate(-90 80 80)"><title>{`${item.label}: ${item.value}`}</title></circle>;
      offset += length;
      return circle;
    })}
    <text x="80" y="86" textAnchor="middle" className="donut-total">{total}</text>
  </svg>
  <ul className="chart-legend">{data.map((item, index) => <li key={item.label}><i style={{ background: PALETTE[index % PALETTE.length] }} />{item.label} <b>{item.value}</b></li>)}</ul></div>;
}
