# Permission Matrix

Enforced in `apps/api/src/lib/context.ts` and in each module. The UI only mirrors it.

Roles: **Super admin** (platform flag on the user), **Owner** (role on a membership), **Manager** (assigned per accounting month), **Member**.

| Action                                                            | Super admin |   Owner   | Manager of that month |       Member        |
| ----------------------------------------------------------------- | :---------: | :-------: | :-------------------: | :-----------------: |
| View dashboard, members, meals, bazar, bills, reports of own mess | all messes  |     ✓     |           ✓           |          ✓          |
| Edit meals, deposits, refunds, adjustments, reversals             |      ✓      |     ✗     |           ✓           |          ✗          |
| Bills and bill payments                                           |      ✓      |     ✗     |           ✓           |          ✗          |
| Add bazar entry                                                   |      ✓      |     ✓     |           ✓           |    ✓ (self only)    |
| Edit / void bazar entry                                           |      ✓      | own, ≤48h |      ✓ any time       |      own, ≤48h      |
| Add / deactivate members, invitations                             |      ✓      |     ✓     |   ✓ (add & invite)    |          ✗          |
| Workspace settings, meal types, join code                         |      ✓      |     ✓     |           ✗           |          ✗          |
| Appoint manager directly (open month)                             |      ✓      |     ✓     |           ✓           |          ✗          |
| Assign room-rent / bua collectors                                 |      ✓      |     ✓     |           ✓           |          ✗          |
| Nominate next manager                                             |      ✓      |     ✓     |           ✓           | ✗ (nominee accepts) |
| Review / close month                                              |      ✓      |     ✗     |           ✓           |          ✗          |
| Reopen closed month (reason required)                             |      ✓      |     ✓     |           ✓           |          ✗          |
| Transfer ownership                                                |      ✓      |     ✓     |           ✗           |          ✗          |
| Activity log                                                      |      ✓      |     ✓     |           ✓           |          ✗          |
| Platform: tenants, users, suspend, activity                       |      ✓      |     ✗     |           ✗           |          ✗          |

Notes

- A closed month is read-only for everyone, including the super admin; reopen it first.
- Super admin has full read/write on every mess (product owner's requirement, overriding the original "no routine access" line). Every change made this way is stored with `viaSuperAdmin = true` and is visible in that mess's activity log.
- The super admin flag can only be granted by the `seed:admin` command or by another super admin.
- A suspended mess is read-only for its members.
