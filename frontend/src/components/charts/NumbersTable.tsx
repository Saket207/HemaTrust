import React from 'react';
import '../../styles/workspace/b-charts.css';

interface Props {
  summary?: string;
  caption: string;
  head: string[];
  rows: React.ReactNode[][];
}

const Table: React.FC<Omit<Props, 'summary'>> = ({ caption, head, rows }) => (
  <div className="b-table-wrap" tabIndex={0} role="region" aria-label={caption}>
    <table className="b-table b-stack">
      <caption className="sr-only">{caption}</caption>
      <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>
        {rows.map((cells, i) => (
          <tr key={i}>{cells.map((c, j) => (j === 0 ? <th key={j} scope="row">{c}</th> : <td key={j} data-label={head[j]}><span>{c}</span></td>))}</tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** The exact numbers behind a chart. On a phone each row becomes a small card. With `summary` it stays folded until asked for. */
export const NumbersTable: React.FC<Props> = ({ summary, ...table }) =>
  summary ? (
    <details className="b-details">
      <summary>{summary}</summary>
      <Table {...table} />
    </details>
  ) : (
    <Table {...table} />
  );
