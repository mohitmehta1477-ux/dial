import { z } from "zod";
const id = z.string().regex(/^[1-9]\d{0,39}$/);
const coord = z.number().min(0).max(1);
const tag = z
  .object({
    username: z.string().regex(/^(?!.*\.\.)(?!.*\.$)[a-z0-9_.]{1,30}$/),
    x: coord.optional(),
    y: coord.optional(),
  })
  .strict();
export const extendedFields = {
  place: id.optional(),
  trial: z.enum(["MANUAL", "SS_PERFORMANCE"]).optional(),
  people: z
    .array(tag)
    .min(1)
    .max(10)
    .refine((a) => new Set(a.map((x) => x.username)).size === a.length)
    .optional(),
  products: z
    .array(id)
    .min(1)
    .max(5)
    .refine((a) => new Set(a).size === a.length)
    .optional(),
};
export function validExtras(m, ig, format) {
  if (!ig) return !m.trial && !m.people && !m.products && (!m.place || format === "text");
  if (m.trial && (format !== "reel" || m.collaborators || m.shareToFeed !== undefined))
    return false;
  if ((m.products || m.place) && !["image", "reel"].includes(format)) return false;
  if (
    m.people &&
    (!["image", "reel", "story"].includes(format) ||
      m.people.some((t) =>
        format === "reel"
          ? t.x !== undefined || t.y !== undefined
          : t.x === undefined || t.y === undefined,
      ))
  )
    return false;
  return format !== "story" || Object.keys(m).every((k) => k === "people");
}
export function igFields(m) {
  return {
    ...(m.place ? { location_id: m.place } : {}),
    ...(m.trial ? { trial_params: JSON.stringify({ graduation_strategy: m.trial }) } : {}),
    ...(m.people ? { user_tags: JSON.stringify(m.people) } : {}),
    ...(m.products
      ? { product_tags: JSON.stringify(m.products.map((product_id) => ({ product_id }))) }
      : {}),
  };
}
