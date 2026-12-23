import type { Metadata } from "next";
import { headers } from "next/headers";
import { siteOrigin } from "@/modules/ai/address";
import { AllowCard } from "@/modules/ai/allow";
import { getAsks } from "@/modules/ai/data";
import { isForUs, isId, isReturnAddress } from "@/modules/ai/oauth";
import { getWords } from "@/modules/company/mine";
import { getMe } from "@/modules/me/data";
import { BesideBrand, CardFoot, CardHead } from "@/modules/sign-in/card";
import { WordsProvider } from "@/modules/words/context";

export const metadata: Metadata = { title: "Connect an AI assistant" };
export const instant = false;

const words = "Your own AI assistant can work with DayDesk for you. It sees only what you can see.";

/** An AI app sends the person here. They sign in first, with their second step if they have one. */
export default async function AllowPage({ searchParams }: PageProps<"/connect-ai/allow">) {
  await getMe();
  const asked = await searchParams;
  const one = (name: string) => (typeof asked[name] === "string" ? asked[name] : undefined);
  const [app, back, challenge] = [one("client_id"), one("redirect_uri"), one("code_challenge")];
  const sent = await headers();
  const fits =
    isId(app) &&
    isReturnAddress(back) &&
    one("response_type") === "code" &&
    one("code_challenge_method") === "S256" &&
    /^[A-Za-z0-9_-]{43}$/.test(challenge ?? "") &&
    isForUs(one("resource"), sent);
  const asks = fits ? await getAsks(app, back) : null;
  if (!fits || !asks)
    return (
      <BesideBrand words={words}>
        <CardHead title="This request can't be used" />
        <div className="cb stack">
          <p>The AI app sent something that DayDesk doesn&apos;t know. Start again in the AI app.</p>
        </div>
        <CardFoot />
      </BesideBrand>
    );
  const no = new URL(back);
  no.searchParams.set("error", "access_denied");
  if (one("state") !== undefined) no.searchParams.set("state", one("state")!);
  no.searchParams.set("iss", siteOrigin(sent));
  return (
    <WordsProvider words={await getWords()}>
      <BesideBrand words={words}>
        <AllowCard {...asks} asked={{ app, back, challenge: challenge!, state: one("state") ?? null }} no={no.href} />
      </BesideBrand>
    </WordsProvider>
  );
}
