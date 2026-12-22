import type { NextRequest } from "next/server";
import { openConsole } from "@/modules/console/console";

type Asked = { params: Promise<{ path?: string[] }> };
const answer = async (request: NextRequest, { params }: Asked) => openConsole(request, (await params).path ?? []);

export { answer as GET, answer as POST };
