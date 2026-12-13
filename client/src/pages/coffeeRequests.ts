// Separate from the page so a coffee card can prefetch without importing it.
export const coffeeRequests = (id: string) =>
  ({
    coffee: `/coffees/${id}`,
    shots: `/shots?coffeeId=${id}`,
  }) as const;
