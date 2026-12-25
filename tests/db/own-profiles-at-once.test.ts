import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, createPool, type Query } from "./client";
import { demo, signedIn, twoAtOnce } from "./two-at-once";

// Two connections at once, on Demo Exports. Nothing here is kept.
const pool = createPool();
const together = twoAtOnce(pool);

describe("a productivity profile", () => {
  const profile = randomUUID();
  // Its days are counted again when it gets one. None of that stays either.
  let newest = 0;
  beforeAll(async () => {
    newest = Number((await pool.query("select coalesce(max(id), 0) as id from app.recounts")).rows[0].id);
    await pool.query(
      `insert into public.productivity_profiles (id, entity_id, name) values ($1, ${demo}, 'At the same moment')`,
      [profile],
    );
  });
  afterAll(async () => {
    const { rows } = await pool.query(
      "delete from public.productivity_profiles where id = $1 returning scope_set_id as scope",
      [profile],
    );
    await pool.query("delete from public.scope_sets where id = $1", [rows[0].scope]);
    await pool.query("delete from app.recounts where id > $1", [newest]);
    await pool.end();
  });
  const rahul = `(select l.user_id from public.user_logins l join public.users u on u.id = l.user_id
    where u.entity_id = ${demo} and l.username = 'rahul.v')`;

  const scope = "(select scope_set_id from public.productivity_profiles where id = $1)";
  /** What the form of a person does when it gives them the profile. */
  const giveOnForm = async (form: Query) => {
    await form(`select app.hold_seats(${demo})`);
    await form(`select from public.users where id = ${rahul} for update`);
    await form(`select from public.entities where id = ${demo} for no key update`);
    await form(
      `insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id) values (${demo}, ${scope}, 'include', 'person', ${rahul})`,
      [profile],
    );
  };
  const peopleOf = (query: Query) =>
    query(`select target_id from public.scope_items where scope_set_id = ${scope}`, [profile]);

  it("that is given in User Master and saved on its own page at once stops neither", async () => {
    await together(async (page, form, waits) => {
      const signIn = await signedIn(page);
      await giveOnForm(form);
      const saved = as(page, signIn, () =>
        page("select public.profile_put($1, $2)", [
          profile,
          JSON.stringify({ changes: [{ name: "Paint", verdict: "neutral" }] }),
        ]),
      );
      await waits();
      await form("rollback");
      await saved;
      expect(await peopleOf(page)).toHaveLength(0);
    });
  });

  it("that is removed while someone gets it counts for nobody", async () => {
    await together(async (remover, giver, waits) => {
      const signIn = await signedIn(remover);
      await giveOnForm(giver);
      const removed = as(remover, signIn, () => remover("select public.profile_end($1)", [profile]));
      await waits();
      await giver("commit");
      await removed;
      expect(
        await remover(`select l.list from app.lists_over(${demo}, ${rahul}, null, '{}', null) l where l.list = $1`, [
          profile,
        ]),
      ).toHaveLength(0);
      // What was given stays written down, and so does nobody else's.
      expect(await peopleOf(remover)).toHaveLength(1);
    });
  });
});
