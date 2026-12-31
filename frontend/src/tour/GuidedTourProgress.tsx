export default function GuidedTourProgress({ current, total }: { current: number; total: number }) {
  const safeTotal = Math.max(total, 1);
  const safeCurrent = Math.min(Math.max(current, 1), safeTotal);
  return (
    <div
      className="guided-tour-progress"
      role="progressbar"
      aria-label="Walkthrough progress"
      aria-valuemin={1}
      aria-valuemax={safeTotal}
      aria-valuenow={safeCurrent}
      aria-valuetext={`Step ${safeCurrent} of ${safeTotal}`}
    >
      <span style={{ width: `${(safeCurrent / safeTotal) * 100}%` }} />
    </div>
  );
}
