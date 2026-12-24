import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, asServer, createPool, refusal, trial, type Query, type Row } from "./client";
import { ask, createProductAdmin, hash, newCustomer, productId, type ProductAdmin } from "./product-admin";
import { createCustomer, type Customer } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

const ip = "192.0.2.9";
const device = "Chrome on Mac";
const withAdmin = (work: (query: Query, admin: ProductAdmin) => Promise<void>) =>
  trial(pool, async (query) => {
    // As it is meant to be. The tests of the pause switch it off themselves.
    await query("update public.platform_settings set console_email_code = true");
    await work(query, await createProductAdmin(query));
  });
const withBoth = (work: (query: Query, admin: ProductAdmin, a: Customer) => Promise<void>) =>
  withAdmin(async (query, admin) => work(query, admin, await createCustomer(query, "Customer A", "7302948156")));

const activity = (query: Query) =>
  query<{ action: string; detail: string | null; admin_name: string; entity_id: string | null }>(
    "select action, detail, admin_name, entity_id from public.platform_audit where created_at >= now() order by created_at, action",
  );
/** The refusal of a console function, asked with the server key. */
const refused = async (query: Query, sql: string, values: unknown[]) => {
  await query("select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true)");
  await query("set local role service_role");
  const answer = await refusal(query, `select public.${sql}`, values);
  await query("reset role");
  return answer;
};

type Start = { address: string | null; wait_seconds: number };
const start = (query: Query, email: string, id: string, token = "sign-in", from: string | null = ip) =>
  ask<Start>(query, "console_sign_in_start($1, $2, $3, $4, $5)", [email, id, hash(token), from, device]);
const failed = (query: Query, step: string, email: string | null, token: string | null = null, from = ip) =>
  ask<{ email: string; name: string }[]>(query, "console_sign_in_failed($1, $2, $3, $4, $5)", [
    step,
    email,
    token && hash(token),
    from,
    device,
  ]);
const authenticator = (query: Query, token: string) =>
  ask<{ secret: string; wait_seconds: number } | null>(query, "console_authenticator_start($1, $2)", [token, ip]);
const authenticatorRight = (query: Query, token: string, step: number) =>
  ask<boolean>(query, "console_authenticator_right($1, $2, $3, $4)", [token, step, ip, device]);
const useCode = (query: Query, code: string, session = "new session") =>
  ask<{ ok: boolean; wait_seconds: number; new_code_needed: boolean }>(query, "console_code_use($1, $2, $3, $4, $5)", [
    hash("sign-in"),
    hash(code),
    hash(session),
    ip,
    device,
  ]);

/** Goes as far as the emailed code, which is 111111. */
async function upToTheCode(query: Query, admin: ProductAdmin) {
  await start(query, admin.email, await productId(query));
  await ask(query, "console_password_right($1, $2)", [hash("sign-in"), ip]);
  await authenticator(query, hash("sign-in"));
  expect(await authenticatorRight(query, hash("sign-in"), 100)).toBe(true);
  return ask<Row>(query, "console_code_send($1, $2)", [hash("sign-in"), hash("111111")]);
}

describe("the Product ID", () => {
  it("has 15 letters and digits, looks like nothing, and leaves out letters that look alike", async () => {
    await trial(pool, async (query) => {
      const drawn = await query<{ id: string }>("select app.new_product_id() as id from generate_series(1, 200)");
      for (const { id } of [...drawn, { id: await productId(query) }]) {
        expect(id).toMatch(/^[A-HJ-NP-Za-km-z2-9]{15}$/);
        expect(id).toMatch(/[A-Z]/);
        expect(id).toMatch(/[a-z]/);
        expect(id).toMatch(/[2-9]/);
        expect(id).not.toMatch(/(.)\1\1/);
        expect(id).not.toMatch(/[A-Za-z]{4}/);
      }
      expect(new Set(drawn.map(({ id }) => id)).size).toBe(200);
    });
  });

  it("can't be changed, removed or added to, not even by the database owner", async () => {
    await trial(pool, async (query) => {
      expect(await refusal(query, "update public.product_identity set product_id = app.new_product_id()")).toMatch(
        /never changes/,
      );
      expect(await refusal(query, "delete from public.product_identity")).toMatch(/never changes/);
      expect(await refusal(query, "truncate public.product_identity")).toMatch(/never changes/);
      expect(
        await refusal(query, "insert into public.product_identity (product_id) values (app.new_product_id())"),
      ).toMatch(/duplicate key/);
    });
  });
});

describe("signing in to the console", () => {
  it("needs the email, the exact Product ID, the password, the authenticator and the emailed code, in that order", async () => {
    await withAdmin(async (query, admin) => {
      expect(await start(query, " ASHA@console.example ", await productId(query))).toEqual({
        address: `${admin.signIn}@sign-in.example`,
        wait_seconds: 0,
      });
      const token = hash("sign-in");
      // Nothing later opens before its turn.
      expect(await authenticator(query, token)).toBeNull();
      expect(await ask(query, "console_code_send($1, $2)", [token, hash("111111")])).toBeNull();
      expect((await useCode(query, "111111")).ok).toBe(false);

      await ask(query, "console_password_right($1, $2)", [token, ip]);
      expect(await ask(query, "console_code_send($1, $2)", [token, hash("111111")])).toBeNull();
      expect(await authenticator(query, token)).toEqual({
        admin_id: admin.id,
        secret: "locked away",
        wait_seconds: 0,
      });
      expect(await authenticatorRight(query, token, 100)).toBe(true);
      expect(await ask(query, "console_code_send($1, $2)", [token, hash("111111")])).toEqual({
        email: admin.email,
        name: "Asha Varghese",
        wait_seconds: 0,
      });
      expect(await ask(query, "console_session($1)", [hash("new session")])).toBeNull();
      expect(await useCode(query, "111111")).toMatchObject({ ok: true });
      expect(await ask(query, "console_session($1)", [hash("new session")])).toMatchObject({ name: "Asha Varghese" });
      // The same sign-in can't be finished twice.
      expect((await useCode(query, "111111", "another")).ok).toBe(false);
      expect((await activity(query)).map((row) => row.action)).toEqual(["Signed in"]);
    });
  });

  it("answers a wrong Product ID, wrong letter case and an unknown email in the same way", async () => {
    await withAdmin(async (query, admin) => {
      const id = await productId(query);
      const swapped = id.replace(/[A-Za-z]/, (letter) =>
        letter === letter.toUpperCase() ? letter.toLowerCase() : letter.toUpperCase(),
      );
      const nothing = { address: null, wait_seconds: 0 };
      expect(await start(query, admin.email, swapped, "a", "192.0.2.1")).toEqual(nothing);
      expect(await start(query, "nobody@console.example", id, "b", "192.0.2.2")).toEqual(nothing);
      expect(await start(query, admin.email, "", "c", "192.0.2.3")).toEqual(nothing);
      expect(await query("select from public.platform_sign_ins where admin_id = $1", [admin.id])).toHaveLength(0);
    });
  });

  it("never lets a customer's Super Admin in", async () => {
    await withBoth(async (query, _admin, a) => {
      const id = await productId(query);
      expect((await start(query, "owner.7302948156@example.com", id)).address).toBeNull();
      expect((await start(query, "owner.7302948156", id)).address).toBeNull();
      // And a console sign-in opens nothing of a customer's.
      const seen = await as(query, _admin.signIn, () => query("select from public.users where entity_id = $1", [a.id]));
      expect(seen).toHaveLength(0);
    });
  });

  it("locks the account for 30 minutes after 5 wrong passwords from any address, and tells every Product Admin once", async () => {
    await withAdmin(async (query, admin) => {
      await createProductAdmin(query, "Binu Thomas");
      const id = await productId(query);
      const told = [];
      for (let i = 1; i <= 5; i++) {
        expect((await start(query, admin.email, id, `try ${i}`, `192.0.2.${i}`)).address).not.toBeNull();
        told.push(await failed(query, "details", admin.email, `try ${i}`, `192.0.2.${i}`));
      }
      expect(told.slice(0, 4)).toEqual([[], [], [], []]);
      expect(told[4]!.map((one) => one.email)).toEqual(expect.arrayContaining([admin.email, "binu@console.example"]));
      const sixth = await start(query, admin.email, id, "try 6", "192.0.2.6");
      expect(sixth.address).toBeNull();
      expect(sixth.wait_seconds).toBeGreaterThan(1790);
      const rows = await activity(query);
      expect(rows.filter((row) => row.action === "Sign-in failed")).toHaveLength(5);
      expect(rows.filter((row) => row.action === "Sign-in locked")).toHaveLength(1);
      await query("update app.limits set locked_until = now() where locked_until is not null");
      expect((await start(query, admin.email, id, "try 7", "192.0.2.6")).address).not.toBeNull();
    });
  });

  it("someone without the Product ID is stopped too, but can't keep the Product Admin out", async () => {
    await withAdmin(async (query, admin) => {
      for (const email of [admin.email, "nobody@console.example"]) {
        for (let i = 1; i <= 5; i++) {
          expect((await start(query, email, "wrong", `try ${i}`, `198.51.${email.length}.${i}`)).wait_seconds).toBe(0);
          await failed(query, "details", email, `try ${i}`, `198.51.${email.length}.${i}`);
        }
        // Known or not, the answer is the same.
        expect((await start(query, email, "wrong", "try 6", "198.51.100.6")).wait_seconds).toBeGreaterThan(1790);
      }
      await upToTheCode(query, admin);
      expect((await useCode(query, "111111")).ok).toBe(true);
    });
  });

  it("a locked sign-in doesn't stop a Product Admin who is already signed in", async () => {
    await withAdmin(async (query, admin) => {
      const id = await productId(query);
      for (let i = 1; i <= 5; i++) {
        await start(query, admin.email, id, `try ${i}`, `198.51.100.${i}`);
        await failed(query, "details", admin.email, `try ${i}`, `198.51.100.${i}`);
      }
      expect((await start(query, admin.email, id, "try 6", "198.51.100.6")).wait_seconds).toBeGreaterThan(1790);
      expect(await authenticator(query, admin.session)).toMatchObject({ secret: "locked away", wait_seconds: 0 });
      expect(await authenticatorRight(query, admin.session, 100)).toBe(true);
      // Guessing the second step inside a session is stopped as well.
      for (let i = 1; i <= 5; i++) {
        await ask(query, "console_authenticator_start($1, $2)", [admin.session, `198.51.101.${i}`]);
        await ask(query, "console_sign_in_failed('authenticator', null, $1, $2, $3)", [
          admin.session,
          `198.51.101.${i}`,
          device,
        ]);
      }
      expect(await authenticator(query, admin.session)).toMatchObject({ secret: null });
    });
  });

  it("a flood of made-up emails sends one email in 30 minutes and can't fill the activity log", async () => {
    await withAdmin(async (query, admin) => {
      const told = [];
      for (let i = 1; i <= 100; i++) {
        const from = `2001:db8:${i}::1`;
        await start(query, `nobody${i % 20}@console.example`, "wrong", `try ${i}`, from);
        told.push(await failed(query, "details", `nobody${i % 20}@console.example`, `try ${i}`, from));
      }
      expect(told.filter((people) => people.length)).toHaveLength(1);
      expect((await activity(query)).length).toBeLessThanOrEqual(61);
      // A real person's failures are still written down.
      await start(query, admin.email, await productId(query), "real");
      await failed(query, "details", admin.email, "real");
      expect((await activity(query)).at(-1)).toMatchObject({ admin_name: "Asha Varghese" });
    });
  });

  it("counts a whole home or office network as one address", async () => {
    await withAdmin(async (query) => {
      for (let i = 1; i <= 5; i++) await start(query, `nobody${i}@console.example`, "wrong", "a", `2001:db8:1:2::${i}`);
      const next = (from: string) => start(query, "nobody6@console.example", "wrong", "a", from);
      expect((await next("2001:db8:1:2:ffff::9")).wait_seconds).toBeGreaterThan(1790);
      expect((await next("2001:db8:1:3::1")).wait_seconds).toBe(0);
    });
  });

  it("locks an address that tries one unknown email after another", async () => {
    await withAdmin(async (query) => {
      const id = await productId(query);
      for (let i = 1; i <= 5; i++) await start(query, `nobody${i}@console.example`, id, `try ${i}`);
      expect((await start(query, "nobody6@console.example", id, "try 6")).wait_seconds).toBeGreaterThan(1790);
      expect((await start(query, "nobody6@console.example", id, "try 7", "192.0.2.77")).wait_seconds).toBe(0);
    });
  });

  it("counts wrong authenticator codes with wrong passwords, and a right password doesn't start the count again", async () => {
    await withAdmin(async (query, admin) => {
      const id = await productId(query);
      for (let i = 1; i <= 5; i++) {
        const token = `try ${i}`;
        expect((await start(query, admin.email, id, token)).address).not.toBeNull();
        await ask(query, "console_password_right($1, $2)", [hash(token), ip]);
        expect(await authenticator(query, hash(token))).toMatchObject({ wait_seconds: 0 });
        await failed(query, "authenticator", null, token);
      }
      expect((await start(query, admin.email, id, "try 6")).wait_seconds).toBeGreaterThan(1790);
      expect((await activity(query))[0]).toMatchObject({ admin_name: "Asha Varghese", detail: "Authenticator code" });
    });
  });

  it("doesn't lock someone whose fifth try is right at every step", async () => {
    await withAdmin(async (query, admin) => {
      for (let i = 1; i <= 4; i++) await start(query, admin.email, "wrong", `try ${i}`);
      await upToTheCode(query, admin);
      expect((await useCode(query, "111111")).ok).toBe(true);
      expect((await start(query, admin.email, await productId(query), "again")).address).not.toBeNull();
    });
  });

  it("takes an authenticator code once", async () => {
    await withAdmin(async (query, admin) => {
      await upToTheCode(query, admin);
      await start(query, admin.email, await productId(query), "second");
      await ask(query, "console_password_right($1, $2)", [hash("second"), ip]);
      expect(await authenticatorRight(query, hash("second"), 100)).toBe(false);
      expect(await authenticatorRight(query, hash("second"), 99)).toBe(false);
      expect(await authenticatorRight(query, hash("second"), 101)).toBe(true);
    });
  });

  it("ends an emailed code after 3 wrong tries, and after 10 minutes", async () => {
    await withAdmin(async (query, admin) => {
      await upToTheCode(query, admin);
      expect(await useCode(query, "222222")).toMatchObject({ ok: false, new_code_needed: false });
      expect(await useCode(query, "222222")).toMatchObject({ ok: false, new_code_needed: false });
      expect(await useCode(query, "222222")).toMatchObject({ ok: false, new_code_needed: true });
      expect((await useCode(query, "111111")).ok).toBe(false);
    });
    await withAdmin(async (query, admin) => {
      await upToTheCode(query, admin);
      await query("update public.platform_sign_ins set code_expires_at = now()");
      expect(await useCode(query, "111111")).toMatchObject({ ok: false, new_code_needed: true });
    });
  });

  it("sends 3 codes in 5 minutes at most", async () => {
    await withAdmin(async (query, admin) => {
      await upToTheCode(query, admin);
      for (const code of ["222222", "333333"])
        expect(await ask(query, "console_code_send($1, $2)", [hash("sign-in"), hash(code)])).toMatchObject({
          wait_seconds: 0,
        });
      const fourth = await ask<Row>(query, "console_code_send($1, $2)", [hash("sign-in"), hash("444444")]);
      expect(fourth.email).toBeUndefined();
      expect(fourth.wait_seconds).toBeGreaterThan(0);
      expect((await useCode(query, "333333")).ok).toBe(true);
    });
  });

  it("gives up an unfinished sign-in after 15 minutes", async () => {
    await withAdmin(async (query, admin) => {
      await upToTheCode(query, admin);
      await query("update public.platform_sign_ins set created_at = now() - interval '15 minutes'");
      expect((await useCode(query, "111111")).ok).toBe(false);
    });
  });

  it("takes a backup code once in place of the authenticator, and says so in the activity", async () => {
    await withAdmin(async (query, admin) => {
      await query("insert into public.platform_backup_codes (admin_id, code_hash) values ($1, $2)", [
        admin.id,
        hash("ABCDE23456"),
      ]);
      const use = (token: string, code: string) =>
        ask<{ ok: boolean }>(query, "console_backup_code_use($1, $2, $3, $4)", [hash(token), hash(code), ip, device]);
      for (const token of ["one", "two"]) {
        await start(query, admin.email, await productId(query), token);
        await ask(query, "console_password_right($1, $2)", [hash(token), ip]);
      }
      expect((await use("one", "WRONG23456")).ok).toBe(false);
      expect((await use("one", "ABCDE23456")).ok).toBe(true);
      expect((await use("two", "ABCDE23456")).ok).toBe(false);
      // The emailed code is still needed.
      expect(await ask(query, "console_code_send($1, $2)", [hash("one"), hash("111111")])).toMatchObject({
        email: admin.email,
      });
      expect((await activity(query)).map((row) => row.action)).toContain("Backup code used");
    });
  });
});

describe("while the emailed code is paused", () => {
  const pause = (query: Query, paused = true) =>
    query("update public.platform_settings set console_email_code = $1", [!paused]);
  const finish = (query: Query, token = "sign-in", session = "new session") =>
    ask<boolean>(query, "console_sign_in_without_code($1, $2, $3, $4)", [hash(token), hash(session), ip, device]);
  const session = (query: Query) => ask<Row | null>(query, "console_session($1)", [hash("new session")]);

  it("the authenticator is the last step, and the activity says that no code was emailed", async () => {
    await withAdmin(async (query, admin) => {
      await pause(query);
      await start(query, admin.email, await productId(query));
      // The password and the authenticator can't be passed over.
      expect(await finish(query)).toBe(false);
      await ask(query, "console_password_right($1, $2)", [hash("sign-in"), ip]);
      expect(await finish(query)).toBe(false);
      expect(await session(query)).toBeNull();
      await authenticator(query, hash("sign-in"));
      expect(await authenticatorRight(query, hash("sign-in"), 100)).toBe(true);
      expect(await finish(query)).toBe(true);
      expect(await session(query)).toMatchObject({ name: "Asha Varghese", second_step_fresh: true });
      expect(await activity(query)).toEqual([
        { action: "Signed in", detail: "Without the emailed code", admin_name: "Asha Varghese", entity_id: null },
      ]);
      // The same sign-in can't be finished twice.
      expect(await finish(query, "sign-in", "another")).toBe(false);
    });
  });

  it("nothing is passed over once the code is needed again, also for a sign-in on its way", async () => {
    await withAdmin(async (query, admin) => {
      await pause(query);
      await upToTheCode(query, admin);
      await pause(query, false);
      expect(await finish(query)).toBe(false);
      expect(await session(query)).toBeNull();
      expect((await useCode(query, "111111")).ok).toBe(true);
      expect((await activity(query)).map((row) => row.detail)).toEqual([null]);
    });
  });

  it("the code is needed when the switch itself is missing", async () => {
    await withAdmin(async (query, admin) => {
      await upToTheCode(query, admin);
      await query("delete from public.platform_settings");
      expect(await finish(query)).toBe(false);
    });
  });

  it("a sign-in ends after 15 minutes, and a removed Product Admin or a stranger's token gets nothing", async () => {
    for (const change of [
      "update public.platform_sign_ins set created_at = now() - interval '15 minutes'",
      "update public.platform_admins set state = 'removed'",
    ])
      await withAdmin(async (query, admin) => {
        await pause(query);
        await upToTheCode(query, admin);
        expect(await finish(query, "made up")).toBe(false);
        await query(change);
        expect(await finish(query)).toBe(false);
      });
  });

  it("a lock holds here too", async () => {
    await withAdmin(async (query, admin) => {
      await pause(query);
      await upToTheCode(query, admin);
      const id = await productId(query);
      for (let i = 1; i <= 5; i++) await start(query, admin.email, id, `try ${i}`, `198.51.100.${i}`);
      expect(await finish(query)).toBe(false);
      await query("update app.limits set locked_until = now() where locked_until is not null");
      expect(await finish(query)).toBe(true);
    });
  });

  it("is a choice that only a reviewed change makes: nobody signed in, no server call and no console page can", async () => {
    await withBoth(async (query, admin, a) => {
      const [column] = await query(
        "select column_default, is_nullable from information_schema.columns where table_name = 'platform_settings' and column_name = 'console_email_code'",
      );
      expect(column).toEqual({ column_default: "true", is_nullable: "NO" });
      await pause(query, false);
      const change = "update public.platform_settings set console_email_code = false";
      const denied = /permission denied/;
      const [owner] = await query<{ auth_user_id: string }>(
        "select l.auth_user_id from public.user_logins l join public.users u on u.id = l.user_id where u.entity_id = $1 limit 1",
        [a.id],
      );
      for (const who of [null, admin.signIn, owner!.auth_user_id])
        expect(await as(query, who, () => refusal(query, change))).toMatch(denied);
      expect(await asServer(query, () => refusal(query, change))).toMatch(denied);
      await ask(query, "prices_save($1, $2)", [
        admin.session,
        {
          yearly_discount_percent: "10",
          support_name: "DayDesk support",
          support_email: "support@daydesk.in",
          console_email_code: false,
        },
      ]);
      expect(await query("select console_email_code from public.platform_settings")).toEqual([
        { console_email_code: true },
      ]);
    });
  });
});

describe("a console session", () => {
  const check = (query: Query, admin: ProductAdmin) => ask<Row | null>(query, "console_session($1)", [admin.session]);

  it("ends after 30 quiet minutes, 8 hours after signing in, and when the person signs out", async () => {
    await withAdmin(async (query, admin) => {
      expect(await check(query, admin)).toMatchObject({ name: "Asha Varghese", second_step_fresh: true });
      await query("update public.platform_sessions set last_active_at = now() - interval '29 minutes'");
      expect(await check(query, admin)).not.toBeNull();
      await query("update public.platform_sessions set last_active_at = now() - interval '30 minutes'");
      expect(await check(query, admin)).toBeNull();
    });
    await withAdmin(async (query, admin) => {
      await query("update public.platform_sessions set created_at = now() - interval '8 hours'");
      expect(await check(query, admin)).toBeNull();
    });
    await withAdmin(async (query, admin) => {
      await ask(query, "console_session_end($1)", [admin.session]);
      expect(await check(query, admin)).toBeNull();
      expect((await activity(query)).map((row) => row.action)).toEqual(["Signed out"]);
    });
  });

  it("ends at once when the Product Admin is removed", async () => {
    await withAdmin(async (query, admin) => {
      await query("update public.platform_admins set state = 'removed'");
      expect(await check(query, admin)).toBeNull();
    });
  });

  it("asks for a fresh authenticator code 5 minutes after the last one, for every change", async () => {
    await withBoth(async (query, admin, a) => {
      await query("update public.platform_sessions set second_step_at = now() - interval '5 minutes'");
      expect(await check(query, admin)).toMatchObject({ second_step_fresh: false });
      const changes: [string, unknown[]][] = [
        ["customer_create($1, $2, $3, $4)", [admin.session, randomUUID(), newCustomer, hash("link")]],
        ["customer_invite($1, $2, $3)", [admin.session, a.id, hash("link")]],
        ["customer_update_plan($1, $2, $3, $4)", [admin.session, randomUUID(), a.id, {}]],
        ["customer_renew($1, $2, $3, $4)", [admin.session, randomUUID(), a.id, 12]],
        ["customer_lock($1, $2)", [admin.session, a.id]],
        ["customer_unlock($1, $2)", [admin.session, a.id]],
        ["invoice_add($1, $2, $3, $4)", [admin.session, randomUUID(), a.id, {}]],
        ["payment_record($1, $2, $3)", [admin.session, randomUUID(), {}]],
        ["prices_save($1, $2)", [admin.session, {}]],
        ["console_backup_codes_create($1, $2)", [admin.session, [hash("a")]]],
      ];
      for (const [sql, values] of changes) expect(await refused(query, sql, values), sql).toBe("second_step_needed");
      await authenticator(query, admin.session);
      expect(await authenticatorRight(query, admin.session, 500)).toBe(true);
      expect(await refused(query, "customer_lock($1, $2)", [admin.session, a.id])).toBeUndefined();
    });
  });

  it("is needed for every console page and change", async () => {
    await withBoth(async (query, _admin, a) => {
      const nobody = hash("nobody");
      const everything: [string, unknown[]][] = [
        ["console_customers($1, '', null, null, false, 1)", [nobody]],
        ["console_customer($1, $2)", [nobody, a.id]],
        ["console_usage($1, 1)", [nobody]],
        ["console_settings($1)", [nobody]],
        ["console_activity($1, 1)", [nobody]],
        ["customer_create($1, $2, $3, $4)", [nobody, randomUUID(), newCustomer, hash("link")]],
        ["customer_lock($1, $2)", [nobody, a.id]],
        ["prices_save($1, $2)", [nobody, {}]],
      ];
      for (const [sql, values] of everything) expect(await refused(query, sql, values), sql).toBe("expired");
    });
  });

  it("no console function is open to visitors or to customers' people", async () => {
    await trial(pool, async (query) => {
      const open = await query(
        `select p.proname from pg_proc p
         where p.pronamespace = 'public'::regnamespace and p.proname ~ '^(console_|customer_|payment_|invoice_|prices_)'
           and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`,
      );
      expect(open).toEqual([]);
    });
  });
});

describe("setting up a Product Admin", () => {
  const link = hash("set-up link");
  const browser = hash("set-up browser");
  const open = (query: Query, from = browser) => ask<Row | null>(query, "console_set_up_open($1, $2)", [link, from]);
  const save = async (query: Query, signIn = randomUUID()) => {
    await query("insert into auth.users (id, email) values ($1, $2)", [signIn, `${signIn}@sign-in.example`]);
    await ask(query, "console_set_up_save($1, $2, $3, $4, $5, $6)", [
      link,
      browser,
      "Asha Varghese",
      " Asha@Console.example ",
      signIn,
      "new secret",
    ]);
    return signIn;
  };

  it("works once, step by step, and only then lets the person sign in", async () => {
    await trial(pool, async (query) => {
      await query("select app.invite_product_admin($1)", [link]);
      expect(await open(query)).toEqual({ step: "details" });
      const id = await productId(query);
      const right = (typed: string) => ask<Row>(query, "console_set_up_start($1, $2, $3)", [link, typed, ip]);
      expect(await right("wrong")).toMatchObject({ ok: false });
      expect(await right(id)).toMatchObject({ ok: true });
      await save(query);
      expect(await open(query)).toMatchObject({
        step: "authenticator",
        secret: "new secret",
        admin_id: expect.any(String),
      });
      // Another browser with the same link starts from the beginning and doesn't see the secret.
      expect(await open(query, hash("someone else"))).toEqual({ step: "details" });
      expect((await start(query, "asha@console.example", id)).address).toBeNull();

      const codes = Array.from({ length: 10 }, (_, i) => hash(`code ${i}`));
      expect(await ask(query, "console_set_up_confirm($1, $2, $3, $4)", [link, browser, 100, codes])).toBe(true);
      expect((await start(query, "asha@console.example", id)).address).toBeNull();
      await ask(query, "console_set_up_finish($1, $2)", [link, browser]);
      expect(await open(query)).toBeNull();
      expect((await start(query, "asha@console.example", id, "real")).address).toMatch(/@sign-in\.example$/);
      expect((await activity(query)).map((row) => row.action)).toContain("Product Admin set up");
      expect(await query("select from public.platform_backup_codes where created_at >= now()")).toHaveLength(10);
    });
  });

  it("ends after 7 days", async () => {
    await trial(pool, async (query) => {
      await query("select app.invite_product_admin($1)", [link]);
      await query("update public.platform_admins set set_up_until = now() where set_up_link_hash = $1", [link]);
      expect(await open(query)).toBeNull();
      expect(await refused(query, "console_set_up_finish($1, $2)", [link, browser])).toBe("expired");
    });
  });

  it("locks an address after 5 wrong Product IDs", async () => {
    await trial(pool, async (query) => {
      await query("select app.invite_product_admin($1)", [link]);
      for (let i = 0; i < 5; i++) await ask(query, "console_set_up_start($1, $2, $3)", [link, "wrong", ip]);
      const answer = await ask<Row>(query, "console_set_up_start($1, $2, $3)", [link, await productId(query), ip]);
      expect(answer.ok).toBe(false);
      expect(answer.wait_seconds).toBeGreaterThan(1790);
    });
  });

  it("a password can be chosen during set-up only", async () => {
    await withAdmin(async (query, admin) => {
      expect(
        await refusal(query, "update auth.users set encrypted_password = 'x' where id = $1", [admin.signIn]),
      ).toMatch(/^forbidden/);
      expect(await refusal(query, "update auth.users set email = 'x@y.example' where id = $1", [admin.signIn])).toMatch(
        /^forbidden/,
      );
    });
    await trial(pool, async (query) => {
      await query("select app.invite_product_admin($1)", [link]);
      const signIn = await save(query);
      expect(
        await refusal(query, "update auth.users set encrypted_password = 'x' where id = $1", [signIn]),
      ).toBeUndefined();
    });
  });

  it("a reset ends the person's sessions and starts again with new codes", async () => {
    await withAdmin(async (query, admin) => {
      await query("insert into public.platform_backup_codes (admin_id, code_hash) values ($1, 'x')", [admin.id]);
      await query("select app.invite_product_admin($1, $2)", [link, admin.id]);
      expect(await ask(query, "console_session($1)", [admin.session])).toBeNull();
      expect((await start(query, admin.email, await productId(query))).address).toBeNull();
      expect(await query("select from public.platform_backup_codes where admin_id = $1", [admin.id])).toHaveLength(0);
      expect(await open(query)).toEqual({ step: "details" });
    });
  });
});

describe("creating a customer", () => {
  const create = (query: Query, admin: ProductAdmin, changes: Row = {}, request = randomUUID(), link = "link") =>
    ask<Row & { id: string }>(query, "customer_create($1, $2, $3, $4)", [
      admin.session,
      request,
      { ...newCustomer, ...changes },
      hash(link),
    ]);

  it("makes the customer, its roles, first location, Super Admin, subscription and invitation in one step", async () => {
    await withAdmin(async (query, admin) => {
      const made = await create(query, admin);
      expect(made).toMatchObject({ email: "nila@lakeview.example", first_name: "Nila", repeated: false });
      const [customer] = await query(
        `select e.name, e.short_name, e.status, e.is_demo, e.support_email, e.monitoring_basis_confirmed_by,
           e.org_id ~ '^[1-9][0-9]{9}$' as numbered,
           s.plan, s.pc_seats, s.work_seats, s.pc_price::float, s.work_price::float, s.price, s.currency,
           s.term_start::text, s.term_end::text,
           (select count(*)::int from public.roles where entity_id = e.id) as roles,
           (select count(*)::int from public.locations where entity_id = e.id) as locations
         from public.entities e join public.subscriptions s on s.entity_id = e.id where e.id = $1`,
        [made.id],
      );
      expect(customer).toEqual({
        name: "Lakeview Traders Private Limited",
        short_name: "Lakeview",
        status: "active",
        is_demo: false,
        support_email: "nila@lakeview.example",
        monitoring_basis_confirmed_by: "Nila Rao",
        numbered: true,
        plan: "both",
        pc_seats: 10,
        work_seats: 5,
        pc_price: 450,
        work_price: 90,
        price: "custom",
        currency: "INR",
        term_start: "2027-01-01",
        term_end: "2027-12-31",
        roles: 5,
        locations: 1,
      });
      expect(await ask(query, "invite_open($1)", [hash("link")])).toMatchObject({
        company: "Lakeview Traders Private Limited",
        role: "Super Admin",
        username: "nila",
      });
      expect((await activity(query))[0]).toMatchObject({ action: "Customer created", entity_id: made.id });
      expect(
        await query("select action, actor_name, via from public.audit_log where entity_id = $1", [made.id]),
      ).toEqual([{ action: "Customer created", actor_name: "DayDesk", via: "console" }]);
    });
  });

  it("refuses an email that is already used, and saves nothing", async () => {
    await withBoth(async (query, admin) => {
      const values = [
        admin.session,
        randomUUID(),
        { ...newCustomer, email: "Owner.7302948156@Example.com" },
        hash("link"),
      ];
      expect(await refused(query, "customer_create($1, $2, $3, $4)", values)).toBe("duplicate: email");
      expect(await query("select from public.entities where name = $1", [newCustomer.name])).toHaveLength(0);
    });
  });

  it("gives the same answer when the form is sent twice", async () => {
    await withAdmin(async (query, admin) => {
      const request = randomUUID();
      const first = await create(query, admin, {}, request);
      expect(await create(query, admin, {}, request, "other link")).toEqual({ ...first, repeated: true });
      expect(await query("select from public.entities where name = $1", [newCustomer.name])).toHaveLength(1);
    });
  });

  it("forgets the answer to an old form after a day, with the contact's details in it", async () => {
    await withAdmin(async (query, admin) => {
      const request = randomUUID();
      await create(query, admin, {}, request);
      await query("update app.console_requests set created_at = now() - interval '25 hours'");
      await create(query, admin, { name: "Other", email: "b@other.example" }, undefined, "two");
      expect(await query("select from app.console_requests where id = $1", [request])).toHaveLength(0);
    });
  });

  it("finds a free username when the first choice is taken", async () => {
    await withAdmin(async (query, admin) => {
      await create(query, admin);
      const second = await create(query, admin, { email: "nila@other.example", name: "Other" }, undefined, "two");
      expect(await query("select username from public.user_logins where entity_id = $1", [second.id])).toEqual([
        { username: "nila2" },
      ]);
      const short = await create(query, admin, { email: "_a@short.example", name: "Short" }, undefined, "three");
      expect(await query("select username from public.user_logins where entity_id = $1", [short.id])).toEqual([
        { username: "admin.a" },
      ]);
    });
  });

  it("uses the list prices, which the console sets, and warns about a custom price under the lowest one", async () => {
    await withAdmin(async (query, admin) => {
      const list = { price: "list", pc_price: null, work_price: null };
      const values = [admin.session, randomUUID(), { ...newCustomer, ...list }, hash("link")];
      expect(await refused(query, "customer_create($1, $2, $3, $4)", values)).toBe("no_list_price");
      expect(await create(query, admin, { pc_price: 1 }, undefined, "zero")).toMatchObject({ below_lowest: false });

      const prices = {
        pc_list_price: 600,
        work_list_price: 120,
        pc_lowest_price: 400,
        work_lowest_price: 80,
        yearly_discount_percent: 10,
        support_name: "DayDesk support",
        support_email: "support@daydesk.in",
      };
      await ask(query, "prices_save($1, $2)", [admin.session, prices]);
      const listed = await create(query, admin, { ...list, name: "Listed", email: "a@listed.example" }, undefined, "1");
      expect(listed.below_lowest).toBe(false);
      expect(
        await query(
          "select pc_price::int, work_price::int, discount_percent::int from public.subscriptions where entity_id = $1",
          [listed.id],
        ),
      ).toEqual([{ pc_price: 600, work_price: 120, discount_percent: 10 }]);
      const cheap = await create(
        query,
        admin,
        { pc_price: 399.5, name: "Cheap", email: "a@cheap.example" },
        undefined,
        "2",
      );
      expect(cheap.below_lowest).toBe(true);
    });
  });

  it.each([
    ["name", { name: " " }],
    ["pc_seats", { pc_seats: 0 }],
    ["pc_seats", { plan: "work", pc_seats: 3 }],
    ["work_seats", { plan: "work", pc_seats: 0, work_seats: 0 }],
    ["pc_price", { pc_price: -1 }],
    ["months", { months: 0 }],
    ["email", { email: "nobody" }],
    ["phone", { phone: "98765" }],
    ["basis_confirmed_on", { basis_confirmed_on: null }],
    ["basis_confirmed_on", { basis_confirmed_on: "2099-01-01" }],
    ["basis_confirmed_by", { basis_confirmed_by: "" }],
    ["plan", { plan: "gold" }],
  ])("refuses a wrong %s (%j)", async (field, changes) => {
    await withAdmin(async (query, admin) => {
      const values = [admin.session, randomUUID(), { ...newCustomer, ...changes }, hash("link")];
      expect(await refused(query, "customer_create($1, $2, $3, $4)", values)).toBe(`invalid: ${field}`);
    });
  });

  it("sends a new invitation until the Super Admin has joined", async () => {
    await withAdmin(async (query, admin) => {
      const { id } = await create(query, admin);
      expect(await ask(query, "customer_invite($1, $2, $3)", [admin.session, id, hash("newer")])).toMatchObject({
        email: "nila@lakeview.example",
      });
      expect(await ask(query, "invite_open($1)", [hash("link")])).toBeNull();
      const signIn = randomUUID();
      await query("insert into auth.users (id, email) values ($1, $2)", [signIn, `${signIn}@sign-in.example`]);
      await ask(query, "invite_finish($1, $2)", [hash("newer"), signIn]);
      expect(await refused(query, "customer_invite($1, $2, $3)", [admin.session, id, hash("third")])).toBe("in_use");
    });
  });
});

describe("subscriptions and payments", () => {
  const subscribe = (query: Query, a: Customer, from: string, to: string) =>
    query(
      `insert into public.subscriptions (entity_id, plan, pc_seats, work_seats, pc_price, work_price, price, currency, term_start, term_end)
       values ($1, 'both', 10, 5, 500, 100, 'custom', 'INR', $2, $3)`,
      [a.id, from, to],
    );
  const clear = (query: Query, a: Customer) =>
    query("delete from public.payments where entity_id = $1", [a.id]).then(() =>
      query("delete from public.subscriptions where entity_id = $1", [a.id]),
    );
  const invoice = { number: "DD-1", amount: 6000, due_on: "2026-12-01", covers_until: "2026-12-31" };

  it("changes the seats and price of the current term, and keeps what they were in both activity logs", async () => {
    await withBoth(async (query, admin, a) => {
      const plan = { plan: "monitoring", pc_seats: 12, work_seats: 0, price: "custom", pc_price: 480, work_price: 0 };
      await ask(query, "customer_update_plan($1, $2, $3, $4)", [admin.session, randomUUID(), a.id, plan]);
      expect(
        await query("select plan, pc_seats, work_seats, pc_price::int from public.subscriptions where entity_id = $1", [
          a.id,
        ]),
      ).toEqual([{ plan: "monitoring", pc_seats: 12, work_seats: 0, pc_price: 480 }]);
      for (const table of ["platform_audit", "audit_log"]) {
        const [row] = await query<{ before_after: { before: Row; after: Row } }>(
          `select before_after from public.${table} where entity_id = $1 and action = 'Plan changed'`,
          [a.id],
        );
        expect(row!.before_after.after).toMatchObject({ plan: "monitoring", pc_seats: 12 });
      }
    });
  });

  it("renews from the day after the last term, once for each press", async () => {
    await withBoth(async (query, admin, a) => {
      await clear(query, a);
      await subscribe(query, a, "2026-02-01", "2027-01-31");
      const request = randomUUID();
      for (let i = 0; i < 2; i++) await ask(query, "customer_renew($1, $2, $3, $4)", [admin.session, request, a.id, 1]);
      expect(
        await query(
          "select term_start::text, term_end::text, pc_seats from public.subscriptions where entity_id = $1 order by 1",
          [a.id],
        ),
      ).toEqual([
        { term_start: "2026-02-01", term_end: "2027-01-31", pc_seats: 10 },
        { term_start: "2027-02-01", term_end: "2027-02-28", pc_seats: 10 },
      ]);
    });
  });

  const terms = (query: Query, a: Customer) =>
    query(
      `select term_start::text, term_end::text, pc_seats, pc_price::int, discount_percent::int
       from public.subscriptions where entity_id = $1 order by 1`,
      [a.id],
    );
  const renew = (query: Query, admin: ProductAdmin, a: Customer, months: number) =>
    ask(query, "customer_renew($1, $2, $3, $4)", [admin.session, randomUUID(), a.id, months]);
  const setPrices = (query: Query, admin: ProductAdmin) =>
    ask(query, "prices_save($1, $2)", [
      admin.session,
      {
        pc_list_price: 600,
        work_list_price: 120,
        pc_lowest_price: 400,
        work_lowest_price: 80,
        yearly_discount_percent: 10,
        support_name: "DayDesk support",
        support_email: "support@daydesk.in",
      },
    ]);
  const listed = { plan: "both", pc_seats: 50, work_seats: 5, price: "list" };

  it("a changed plan also counts for a term that was renewed early", async () => {
    await withBoth(async (query, admin, a) => {
      await clear(query, a);
      await setPrices(query, admin);
      await subscribe(query, a, "2026-12-01", "2027-11-30");
      await renew(query, admin, a, 1);
      await ask(query, "customer_update_plan($1, $2, $3, $4)", [admin.session, randomUUID(), a.id, listed]);
      expect(await terms(query, a)).toEqual([
        { term_start: "2026-12-01", term_end: "2027-11-30", pc_seats: 50, pc_price: 600, discount_percent: 10 },
        { term_start: "2027-12-01", term_end: "2027-12-31", pc_seats: 50, pc_price: 600, discount_percent: 0 },
      ]);
      expect(
        await query("select from public.audit_log where entity_id = $1 and action = 'Plan changed'", [a.id]),
      ).toHaveLength(2);
    });
  });

  it("gives the yearly discount to renewals of 12 months or more only", async () => {
    await withBoth(async (query, admin, a) => {
      await clear(query, a);
      await setPrices(query, admin);
      await subscribe(query, a, "2026-12-01", "2026-12-31");
      await ask(query, "customer_update_plan($1, $2, $3, $4)", [admin.session, randomUUID(), a.id, listed]);
      for (const months of [12, 1, 11]) await renew(query, admin, a, months);
      expect((await terms(query, a)).map((term) => term.discount_percent)).toEqual([0, 10, 0, 0]);
    });
  });

  it("counts 12 months from 29 February as a year", async () => {
    await withBoth(async (query) => {
      const yearly = async (from: string, to: string) =>
        (await query<{ yes: boolean }>("select app.is_yearly($1, $2) as yes", [from, to]))[0]!.yes;
      expect(await yearly("2028-02-29", "2029-02-27")).toBe(true);
      expect(await yearly("2027-01-01", "2027-12-31")).toBe(true);
      expect(await yearly("2027-01-01", "2027-12-30")).toBe(false);
    });
  });

  it("keeps an invoice until it is paid, and unlocks the customer when nothing is overdue any more", async () => {
    await withBoth(async (query, admin, a) => {
      const add = (changes: Row = {}) =>
        ask<string>(query, "invoice_add($1, $2, $3, $4)", [
          admin.session,
          randomUUID(),
          a.id,
          { ...invoice, ...changes },
        ]);
      const pay = (payment: string) =>
        ask(query, "payment_record($1, $2, $3)", [
          admin.session,
          randomUUID(),
          { payment_id: payment, paid_on: "2026-12-20", reference: "NEFT 123" },
        ]);
      const status = async () =>
        (await query("select status, locked_at is not null as since from public.entities where id = $1", [a.id]))[0];
      const [first, second] = [await add(), await add({ number: "DD-2" })];
      await ask(query, "customer_lock($1, $2)", [admin.session, a.id]);
      expect(await status()).toEqual({ status: "locked", since: true });
      await pay(first);
      expect(await status()).toEqual({ status: "locked", since: true });
      await pay(second);
      expect(await status()).toEqual({ status: "active", since: false });
      expect(await query("select status, reference from public.payments where id = $1", [first])).toEqual([
        { status: "paid", reference: "NEFT 123" },
      ]);
      const values = [admin.session, randomUUID(), { payment_id: first, paid_on: "2026-12-20", reference: "x" }];
      expect(await refused(query, "payment_record($1, $2, $3)", values)).toBe("in_use");
    });
  });

  it("refuses the same invoice number twice, a card number as a reference, and a payment in the future", async () => {
    await withBoth(async (query, admin, a) => {
      const add = [admin.session, randomUUID(), a.id, invoice];
      const id = await ask<string>(query, "invoice_add($1, $2, $3, $4)", add);
      add[1] = randomUUID();
      const endless = [admin.session, randomUUID(), a.id, { ...invoice, number: "DD-3", covers_until: "soon" }];
      expect(await refused(query, "invoice_add($1, $2, $3, $4)", endless)).toBe("invalid: covers_until");
      expect(await refused(query, "invoice_add($1, $2, $3, $4)", add)).toBe("duplicate: number");
      const pay = (reference: string, paid_on = "2026-12-20") =>
        refused(query, "payment_record($1, $2, $3)", [
          admin.session,
          randomUUID(),
          { payment_id: id, paid_on, reference },
        ]);
      expect(await pay("4111 1111 1111 1111")).toBe("invalid: reference");
      expect(await pay("")).toBe("invalid: reference");
      expect(await pay("NEFT 1", "2099-01-01")).toBe("invalid: paid_on");
    });
  });

  it("shows a customer's Super Admin their own subscription and payments, and nobody else", async () => {
    await withBoth(async (query, _admin, a) => {
      const b = await createCustomer(query, "Customer B", "9180573624");
      for (const table of ["subscriptions", "payments", "usage_events"]) {
        const seen = (person: { signIn: string }) =>
          as(query, person.signIn, () => query<{ entity_id: string }>(`select entity_id from public.${table}`));
        expect(new Set((await seen(a.people.owner)).map((row) => row.entity_id)), table).toEqual(new Set([a.id]));
        expect(await seen(a.people.admin), table).toEqual([]);
        expect(
          (await seen(b.people.owner)).some((row) => row.entity_id === a.id),
          table,
        ).toBe(false);
      }
    });
  });
});

describe("the console's pages", () => {
  type List = { total: number; rows: Row[] };
  const list = (
    query: Query,
    admin: ProductAdmin,
    search = "",
    status: string | null = null,
    plan: string | null = null,
    ending = false,
  ) => ask<List>(query, "console_customers($1, $2, $3, $4, $5, 1)", [admin.session, search, status, plan, ending]);

  it("lists every customer with the subscription columns and nothing else, soonest end first", async () => {
    await withBoth(async (query, admin, a) => {
      await createCustomer(query, "Customer B", "9180573624");
      await query(
        "update public.subscriptions set term_start = app.today() - 360, term_end = app.today() + 10 where entity_id = $1",
        [a.id],
      );
      const { rows, total } = await list(query, admin);
      expect(total).toBe(3);
      expect(Object.keys(rows[0]!).sort()).toEqual(
        [
          "days_left",
          "id",
          "is_demo",
          "last_paid_on",
          "name",
          "org_id",
          "plan",
          "status",
          "subscriber_since",
          "term_end",
          "term_start",
        ].sort(),
      );
      expect(rows[0]).toMatchObject({ name: "Customer A", org_id: "7302948156", status: "active", days_left: 10 });
      expect((await list(query, admin, "", null, null, true)).rows.map((row) => row.name)).toEqual(["Customer A"]);
      expect((await list(query, admin, "omer b")).rows.map((row) => row.name)).toEqual(["Customer B"]);
      expect((await list(query, admin, "7302948156")).rows).toHaveLength(1);
      expect((await list(query, admin, "%")).rows).toHaveLength(0);
      expect((await list(query, admin, "", "locked")).rows).toHaveLength(0);
      expect((await list(query, admin, "", null, "work")).rows).toHaveLength(0);
    });
  });

  it("shows one customer's subscription without anyone's name", async () => {
    await withBoth(async (query, admin, a) => {
      const page = await ask<Row>(query, "console_customer($1, $2)", [admin.session, a.id]);
      expect(page).toMatchObject({ name: "Customer A", owner_joined: true });
      expect(JSON.stringify(page)).not.toMatch(/ Test|@/);
      expect(await ask(query, "console_customer($1, $2)", [admin.session, randomUUID()])).toBeNull();
    });
  });

  it("counts usage in totals only, without the demo company", async () => {
    await withBoth(async (query, admin, a) => {
      await query("delete from public.usage_events where entity_id = $1", [a.id]);
      await query(
        "update public.pcs set last_seen_at = now() - interval '25 hours', program_version = '0.0.9' where id = $1",
        [a.pcs.stores],
      );
      await query("update public.pcs set last_seen_at = now() where id = $1", [a.pcs.employee]);
      await query(
        `insert into public.usage_events (entity_id, day, storage_bytes, live_view_minutes)
         select $1::uuid, first_day - 1, 4000, 1000 from (select date_trunc('month', app.today())::date as first_day) this
         union all select $1, app.today(), 5000, 45`,
        [a.id],
      );
      const usage = await ask<List & { totals: Row }>(query, "console_usage($1, 1)", [admin.session]);
      expect(usage.rows).toHaveLength(1);
      expect(usage.rows[0]).toEqual({
        name: "Customer A",
        pcs_used: 2,
        pc_seats: 10,
        work_used: 7,
        work_seats: 20,
        pcs_reporting: 1,
        storage_bytes: 5000,
        // This month only.
        live_view_minutes: 45,
        versions: [
          { version: "0.0.9", pcs: 1 },
          { version: "0.1.0", pcs: 1 },
        ],
      });
      expect(usage.totals).toMatchObject({ customers: 1, work_used: 7, pcs_reporting: 1 });
      expect(JSON.stringify(usage)).not.toContain("Demo Exports");
    });
  });
});

describe("the console's activity log", () => {
  it("can only be added to", async () => {
    await withBoth(async (query, admin, a) => {
      await ask(query, "customer_lock($1, $2)", [admin.session, a.id]);
      expect(await refusal(query, "update public.platform_audit set action = 'x'")).toMatch(/^forbidden/);
      expect(await refusal(query, "delete from public.platform_audit")).toMatch(/^forbidden/);
      expect(await refusal(query, "truncate public.platform_audit")).toMatch(/^forbidden/);
    });
  });

  it("shows who did what to whom, newest first, and never what was typed", async () => {
    await withBoth(async (query, admin, a) => {
      await failed(query, "details", "someone@private.example");
      await query("select pg_sleep(0.01)");
      await ask(query, "customer_lock($1, $2)", [admin.session, a.id]);
      const { rows, total } = await ask<{ rows: Row[]; total: number }>(query, "console_activity($1, 1)", [
        admin.session,
      ]);
      expect(total).toBe(2);
      expect(rows.map((row) => [row.action, row.customer, row.who])).toEqual(
        expect.arrayContaining([
          ["Customer locked", "Customer A", "Asha Varghese"],
          ["Sign-in failed", null, "Unknown"],
        ]),
      );
      expect(JSON.stringify(rows)).not.toContain("private.example");
    });
  });
});
