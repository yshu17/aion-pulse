// Grey placeholders while a list or a card comes from the database (the look is in bestiary/bestiary.css).

/** The list while its rows come: ten grey rows, a circle and two lines each. */
export function RowsSkeleton() {
  return (
    <ul className="bst-rows" aria-busy="true" aria-label="Загружаю список">
      {Array.from({ length: 10 }, (_, i) => (
        <li key={i} className="bst-row skel"><span className="bst-skel circle" /><span className="bst-row-text"><span className="bst-skel line" /><span className="bst-skel line short" /></span></li>
      ))}
    </ul>
  );
}