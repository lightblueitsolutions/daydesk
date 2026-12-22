export function GET() {
  return Response.json({ version: process.env.NEXT_PUBLIC_APP_VERSION }, { headers: { "cache-control": "no-store" } });
}
