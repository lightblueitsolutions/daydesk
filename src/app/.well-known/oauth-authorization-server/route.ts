import { aboutSignIn, closed, isClosed, said } from "@/modules/ai/oauth";

/** Tells an AI app how the sign-in works (RFC 8414). */
export const GET = async (request: Request) =>
  (await isClosed()) ? closed() : said(200, aboutSignIn(request.headers));
