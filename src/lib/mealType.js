// Returns the meal type key based on HH:MM time string (24h).
// Brunch: 09:00–10:59 · Lunch: 11:00–16:59 · Dinner: everything else.
export function getMealType(time) {
  if (!time) return "dinner";
  const [h] = time.split(":").map(Number);
  if (h >= 9 && h <= 10) return "brunch";
  if (h >= 11 && h <= 16) return "lunch";
  return "dinner";
}
