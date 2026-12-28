// What the RSVP form offers when the couple hasn't listed their own meals.
export const DEFAULT_MEALS = ["Halal", "Vegetarian", "Normal"];

/**
 * Meals to choose from: the couple's comma-separated `weddings.meal_options`, or
 * the defaults. `current` is a saved choice, kept on offer if it was since removed
 * from the list, so nobody's answer silently disappears.
 */
export function mealOptions(text, current = "") {
  const seen = new Map();
  for (const part of String(text ?? "").split(/[,，、\n]/)) {
    const meal = part.trim().slice(0, 60); // as stored in meal_choice
    const key = meal.toLowerCase();
    // "halal" becomes "Halal", so it keeps its translation.
    if (meal && !seen.has(key)) seen.set(key, DEFAULT_MEALS.find((d) => d.toLowerCase() === key) || meal);
  }
  const meals = seen.size > 0 ? [...seen.values()] : [...DEFAULT_MEALS];
  const saved = String(current ?? "").trim();
  return saved && !meals.includes(saved) ? [...meals, saved] : meals;
}
