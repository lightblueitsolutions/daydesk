import { describe, expect, it } from "vitest";
import { mistakesIn, supportEmail } from "@/modules/support/request";

const who = {
  name: "Meera Nair",
  email: "meera@mail.test",
  user_number: "40128391",
  role: "Manager",
  company: "Test Traders",
  org_id: "ORG-204817",
};
const from = { device: "Windows", browser: "Edge" };
const typed = { subject: "The report stays empty", content: "I opened Reports.\n\nNothing came." };

describe("the email of a support request", () => {
  it("always has the same layout, with what DayDesk knows above what the person wrote", () => {
    const { subject, text, replyTo } = supportEmail(who, from, typed);
    expect(subject).toBe("[DayDesk] The report stays empty");
    expect(replyTo).toEqual({ email: "meera@mail.test", name: "Meera Nair" });
    expect(text).toBe(
      [
        "SUPPORT REQUEST",
        "Send the answer to meera@mail.test, never to a no-reply address.",
        [
          "Product: DayDesk",
          "Organisation ID: ORG-204817",
          "Company: Test Traders",
          "Name: Meera Nair",
          "User ID: 40128391",
          "Role: Manager",
          "Email: meera@mail.test",
          "Browser: Edge on Windows",
        ].join("\n"),
        "Subject: The report stays empty",
        "Content:\nI opened Reports.",
        "Nothing came.",
      ].join("\n\n"),
    );
  });

  it("keeps each fact on its own line, whatever a name or a subject holds", () => {
    const { subject, text } = supportEmail({ ...who, company: "Test\nOrganisation ID: ORG-1" }, from, {
      subject: "Help\r\nBcc:  someone@mail.test",
      content: "It stopped working.",
    });
    expect(subject).toBe("[DayDesk] Help Bcc: someone@mail.test");
    expect(text).toContain("\nCompany: Test Organisation ID: ORG-1\n");
    expect(text.match(/^Organisation ID: .*$/gm)).toEqual(["Organisation ID: ORG-204817"]);
  });
});

describe("what is missing in a support request", () => {
  it.each([
    [{ subject: "", content: typed.content }, { subject: "Enter a subject of 3 to 120 letters." }],
    [{ subject: "x".repeat(121), content: typed.content }, { subject: "Enter a subject of 3 to 120 letters." }],
    [{ subject: typed.subject, content: "" }, { content: "Tell us what happened, in a sentence or more." }],
    [{ subject: typed.subject, content: "It fails" }, { content: "Tell us what happened, in a sentence or more." }],
    [{ subject: typed.subject, content: "x".repeat(5001) }, { content: "Use at most 5,000 letters. This has 5,001." }],
  ])("is told beside the box", (words, mistakes) => {
    expect(mistakesIn(words)).toEqual(mistakes);
  });

  it("is nothing when both are there", () => {
    expect(mistakesIn(typed)).toBeUndefined();
    expect(mistakesIn({ subject: "x".repeat(120), content: "x".repeat(5000) })).toBeUndefined();
  });
});
