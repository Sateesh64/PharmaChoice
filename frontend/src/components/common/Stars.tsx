/** The number is read out. The stars are only a picture of it. */
export const Stars = ({ rating }: { rating: number }) => (
  <span role="img" aria-label={`${rating} of 5 stars`} className="tracking-wide whitespace-nowrap">
    <span className="text-wait-ink">{'★'.repeat(Math.round(rating))}</span>
    <span className="text-control">{'☆'.repeat(5 - Math.round(rating))}</span>
  </span>
);
