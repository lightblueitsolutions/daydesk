import "server-only";

const needed = (name: string, value: string | undefined) => {
  if (!value) throw new Error(`${name} is missing`);
  return value;
};

export const databaseUrl = () => needed("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);

export const publishableKey = () =>
  needed("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

/** Preview links don't hold the server key (04-architecture.md section 9), so they do less. The live site must have it. */
export function serverKey() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (process.env.VERCEL_ENV === "production") return needed("SUPABASE_SECRET_KEY", key);
  return key || undefined;
}
