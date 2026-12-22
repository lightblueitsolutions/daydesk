# Security review

What the database lets people reach, and how a new table joins safely. The design is in 04-architecture.md section 5.

## Open to visitors who haven't signed in

Nothing. A function that must be open, such as one that reads an invitation, is added to `openToVisitors` in `tests/db/table-rules.ts` and explained here.

## Adding a customer table

The database tests fail until all of this is true.

1. `entity_id uuid not null references public.entities (id)`, and an index that starts with it.
2. A link to another customer table carries the customer too: `foreign key (entity_id, x_id) references public.x (entity_id, id)`, with an index.
3. In the same migration: row security on, one read rule for `authenticated`, and `grant select`. The rule starts with `entity_id = (select app.my_entity_id())`. Role and scope follow with `and`. Every helper is inside `(select ...)`.
4. No direct writing. A change goes through a checked function that also calls `app.write_audit` in the same transaction.
5. A row for the table in `tests/db/two-customers.ts`, so the A-against-B test covers it.

## Helpers

| Helper | Answers |
|---|---|
| `app.my_user_id()` | Who is asking. Empty when the person isn't active, which closes every table |
| `app.my_entity_id()` | Their customer |
| `app.can('alerts.view')` | Whether their role has this right. The rights are in `app.permissions` |
| `app.my_person_ids()` | The people they see: themselves, their teams and their viewing scope, minus exceptions |
| `app.my_scope_area_ids()` | The Areas in their viewing scope. A PC shows when its Area is here or its person is in `my_person_ids()` |
| `app.my_area_ids()`, `app.my_location_ids()`, `app.my_team_ids()` | The names they may read |
| `app.scope_person_ids(customer, scope)`, `app.scope_area_ids(customer, scope)` | What any scope covers, for rules |
| `app.write_audit(...)` | Adds an audit row. Contact details become "changed" |
| `app.counted_customers()` | Where every usage total starts. It leaves out the demo company |
| `app.create_default_roles(customer)` | The five roles a new customer starts with |
