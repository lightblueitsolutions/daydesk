import Link from "next/link";
import type { ReactNode } from "react";

export type Column<Row> = {
  /** Also the label beside the value when the row becomes a card on a phone. Empty for a column of buttons. */
  head: string;
  /** What a column without a head holds, for people who listen to the page. */
  about?: string;
  cell: (row: Row) => ReactNode;
  number?: boolean;
  wrap?: boolean;
};

export function Table<Row>(props: {
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  /** Opens the row's record. The first column becomes the link and covers the row. */
  href?: (row: Row) => string;
  /** The column that becomes the link when it isn't the first, by its head. */
  linkIn?: string;
  /** The same for a row that opens in a pop-up. */
  onOpen?: (row: Row) => void;
  empty: string;
}) {
  const link = props.linkIn ? props.columns.findIndex(({ head }) => head === props.linkIn) : 0;
  if (props.rows.length === 0) return <div className="empty">{props.empty}</div>;
  return (
    // A table without links is wider than its place on some screens, and then the keyboard must reach it too.
    <div className="scroll" tabIndex={props.href || props.onOpen ? undefined : 0}>
      <table className="t">
        <thead>
          <tr>
            {props.columns.map((column) => (
              <th key={column.head} scope="col" className={column.number ? "r" : undefined}>
                {column.head || <span className="sr">{column.about ?? "Actions"}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {props.rows.map((row) => (
            <tr key={props.rowKey(row)}>
              {props.columns.map((column, place) => (
                <td
                  key={column.head}
                  data-l={column.head}
                  className={[column.number && "r num", column.wrap && "wrap"].filter(Boolean).join(" ") || undefined}
                >
                  {place === link && props.href ? (
                    <Link className="rowlink" href={props.href(row)}>
                      {column.cell(row)}
                    </Link>
                  ) : place === link && props.onOpen ? (
                    <button type="button" className="rowlink" onClick={() => props.onOpen!(row)}>
                      {column.cell(row)}
                    </button>
                  ) : (
                    column.cell(row)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
