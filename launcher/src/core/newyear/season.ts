/**
 * When the New Year theme is on: 15 December to 14 January, by the player's own clock.
 *
 *   inSeason(date) -> boolean
 */
export const inSeason = (date: Date): boolean => {
  const month = date.getMonth(), day = date.getDate();
  return (month === 11 && day >= 15) || (month === 0 && day <= 14);
};
