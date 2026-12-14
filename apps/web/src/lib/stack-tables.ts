import { useEffect, useState } from "react";

/**
 * On phones every `.table` is shown as one card per row (see index.css).
 * A card needs the column name next to each value, so copy it from the header
 * onto the cells, and keep doing so as rows load or change.
 */
export function useStackedTables() {
  const [root, setRoot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!root) return;
    const label = () => {
      for (const table of root.querySelectorAll<HTMLTableElement>("table.table")) {
        const names = [...(table.tHead?.rows[0]?.cells ?? [])].map((c) => c.textContent?.trim() ?? "");
        for (const row of table.querySelectorAll<HTMLTableRowElement>("tbody tr, tfoot tr")) {
          let column = 0;
          for (const cell of row.cells) {
            const actions = cell === row.cells[row.cells.length - 1] && cell.querySelector("button");
            const name = actions || cell.colSpan > 1 ? "" : (names[column] ?? "");
            if (cell.dataset.label !== name) cell.dataset.label = name;
            // A lone dash says nothing on a card, so index.css hides it there.
            cell.toggleAttribute("data-empty", cell.textContent?.trim() === "—");
            column += cell.colSpan;
          }
        }
      }
    };
    label();
    const observer = new MutationObserver(label);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [root]);

  return setRoot;
}
