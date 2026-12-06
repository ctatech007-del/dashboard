'use client';

import { useState } from 'react';

/** A ranked table showing the first 10 rows, with a button that shows the rest. */
export function TopList({ head, rows }: { head: React.ReactNode; rows: React.ReactNode[] }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <div className="overflow-x-auto">
        <table className="table">
          <thead>{head}</thead>
          <tbody>{all ? rows : rows.slice(0, 10)}</tbody>
        </table>
      </div>
      {rows.length > 10 && (
        <button type="button" onClick={() => setAll(!all)} className="btn btn-quiet w-full mt-3">
          {all ? 'Show top 10 ▴' : `Show all ${rows.length} ▾`}
        </button>
      )}
    </>
  );
}
