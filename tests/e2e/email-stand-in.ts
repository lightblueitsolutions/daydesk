/** Stands in for the email service: keeps each email instead of sending it. Run by Playwright. */
import { createServer } from "node:http";
import { emailPort } from "./stand-ins.ts";

type Sent = { to: string; subject: string; text: string; replyTo?: string };
const sent: Sent[] = [];

createServer(async (request, response) => {
  if (request.method === "POST") {
    let body = "";
    for await (const piece of request) body += piece;
    const email = JSON.parse(body);
    // For what a page says when the email service fails.
    const replyTo = email.reply_to?.[0].address;
    if ([email.to[0].email_address.address, replyTo].some((address) => address?.startsWith("nowhere"))) {
      response.statusCode = 500;
      return void response.end("{}");
    }
    sent.push({ to: email.to[0].email_address.address, subject: email.subject, text: email.textbody, replyTo });
  }
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify(sent));
}).listen(emailPort, "127.0.0.1");
