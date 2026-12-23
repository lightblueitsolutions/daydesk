import { connectorPath } from "@/modules/ai/address";
import { aboutConnector, closed, isClosed, said } from "@/modules/ai/oauth";

/** Tells an AI app where the sign-in for the connector is (RFC 9728). */
export async function GET(request: Request, { params }: { params: Promise<{ of?: string[] }> }) {
  const { of } = await params;
  if ((await isClosed()) || (of && `/${of.join("/")}` !== connectorPath)) return closed();
  return said(200, aboutConnector(request.headers));
}
