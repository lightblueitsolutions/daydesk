import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, createPool } from "./client";
import { demo, signedIn, twoAtOnce } from "./two-at-once";

// Two connections at once, on Demo Exports. Nothing here is kept.
const pool = createPool();
const together = twoAtOnce(pool);

describe("a productivity profile", () => {
  const profile = randomUUID();
  // Its days are counted again when it gets one. None of that stays either.
  let newest = 0;
  beforeAll(async () => {
    newest = Number((await pool.query("select coalesce(max(id), 0) as id from app.days_to_sum")).rows[0].id);
    await pool.query(
      `insert into public.productivity_profiles (id, entity_id, name) values ($1, ${demo}, 'At the same moment')`,
      [profile],
    );
  });
  afterAll(async () => {
    await pool.query("delete from public.productivity_profiles where id = $1", [profile]);
    await pool.query("delete from app.days_to_sum where id > $1", [newest]);
    await pool.end();
  });
  const rahul = `(select l.user_id from public.user_logins l join public.users u on u.id = l.user_id
    where u.entity_id = ${demo} and l.username = 'rahul.v')`;

  it("that is given in User Master and on its own page at once stops neither", async () => {
    await together(async (page, form, waits) => {
      const signIn = await signedIn(page);
      const [person] = await page(`select ${rahul} as id`);
      // What saving a person holds, in its order.
      await form(`select app.hold_seats(${demo})`);
      await form("select from public.users where id = $1 for update", [person!.id]);
      const saved = as(page, signIn, () =>
        page("select public.profile_people_save($1, $2, '{}')", [profile, [person!.id]]),
      );
      await waits();
      await form(
        `insert into public.productivity_profile_people (entity_id, user_id, profile_id) values (${demo}, $1, $2)`,
        [person!.id, profile],
      );
      await form("rollback");
      await saved;
    });
  });

  it("that is removed while someone gets it stays with nobody", async () => {
    await together(async (remover, giver, waits) => {
      const signIn = await signedIn(remover);
      await giver("select from public.productivity_profiles where id = $1 for share", [profile]);
      await giver(
        `insert into public.productivity_profile_people (entity_id, user_id, profile_id) values (${demo}, ${rahul}, $1)`,
        [profile],
      );
      const removed = as(remover, signIn, () => remover("select public.profile_end($1)", [profile]));
      await waits();
      await giver("commit");
      await removed;
      expect(
        await remover("select from public.productivity_profile_people where profile_id = $1", [profile]),
      ).toHaveLength(0);
    });
  });
});
